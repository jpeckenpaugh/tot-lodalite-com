/* Tower of Tides — Village renderer
   Classic script. 256 x 240 picture with hand-placed pixel primitives.
   Exposes:
     window.VillageArt { draw, title, terrain, arts }
     window.FieldArt   { draw, title, walkable } (legacy title preserved)
   Content, collision and active events come from window.Book and the shared
   window.Atlas implementation (field/atlas.js). */
(function () {
  'use strict';

  var VIEW_W = 256, VIEW_H = 240, TS = 16;
  var TITLE_HORIZON = 128;

  /* ------------------------------------------------------------------ */
  /*  small helpers                                                      */
  /* ------------------------------------------------------------------ */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function hash(x, y, s) {
    var n = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    n ^= n >>> 16;
    return (n >>> 0) / 4294967296;
  }
  function rng(seed) {
    var s = seed >>> 0;
    return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }
  function noopCanvasCtx() {
    return {
      fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, font: '8px monospace',
      fillRect: function () {}, strokeRect: function () {}, clearRect: function () {},
      drawImage: function () {}, save: function () {}, restore: function () {},
      translate: function () {}, scale: function () {}, rotate: function () {},
      beginPath: function () {}, closePath: function () {}, moveTo: function () {},
      lineTo: function () {}, arc: function () {}, fill: function () {}, stroke: function () {},
      fillText: function () {}, setTransform: function () {}
    };
  }
  function mkCanvas(w, h) {
    if (typeof document !== 'undefined' && document && typeof document.createElement === 'function') {
      try {
        var real = document.createElement('canvas');
        real.width = w; real.height = h;
        var rg = typeof real.getContext === 'function' ? real.getContext('2d') : null;
        if (rg) return real;
      } catch (err) { /* fall through to offscreen shim */ }
    }
    var fake = { width: w, height: h, style: {}, _noop: true };
    fake.getContext = function () { return noopCanvasCtx(); };
    return fake;
  }
  function P(g, x, y, w, h, c) {
    g.fillStyle = c;
    g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }
  function rrectPx(g, x, y, w, h, c) {
    if (w <= 0 || h <= 0) return;
    if (w <= 2 || h <= 2) { P(g, x, y, w, h, c); return; }
    P(g, x + 1, y, w - 2, h, c);
    P(g, x, y + 1, w, h - 2, c);
  }
  function discPx(g, cx, cy, r, c) {
    for (var y = -r; y <= r; y++) {
      var half = Math.floor(Math.sqrt(Math.max(0, r * r - y * y)));
      P(g, cx - half, cy + y, half * 2 + 1, 1, c);
    }
  }
  function linePx(g, x0, y0, x1, y1, c) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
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

  /* lit=true warm golden-hour palette remap for pre-rendered art.
     Unlit canvases are never modified; lit copies are graded once at init. */
  function warmGrade(src) {
    var c = mkCanvas(src.width, src.height), g = c.getContext('2d');
    g.drawImage(src, 0, 0);
    if (!g || typeof g.getImageData !== 'function') return c;
    try {
      var img = g.getImageData(0, 0, src.width, src.height);
      var d = img.data;
      for (var i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        d[i] = clamp(Math.round(d[i] * 1.08 + 13), 0, 255);
        d[i + 1] = clamp(Math.round(d[i + 1] * 1.03 + 9), 0, 255);
        d[i + 2] = clamp(Math.round(d[i + 2] * 0.87 + 5), 0, 255);
      }
      g.putImageData(img, 0, 0);
    } catch (err) {}
    return c;
  }
  function warmGradeList(list) {
    var out = [];
    for (var i = 0; i < list.length; i++) out.push(warmGrade(list[i]));
    return out;
  }

  function bookOf() {
    return (typeof window !== 'undefined' && window.Book && typeof window.Book === 'object') ? window.Book : null;
  }

  function manifestOf() {
    var b = bookOf();
    return (b && b.manifest && typeof b.manifest === 'object') ? b.manifest : null;
  }

  function lightFlagOf(g) {
    var mf = manifestOf();
    var key = mf && typeof mf.lightFlag === 'string' ? mf.lightFlag : '';
    return !!(key && g && g.flags && typeof g.flags === 'object' && g.flags[key]);
  }

  function defaultMapId() {
    var b = bookOf();
    if (!b || !b.maps || typeof b.maps !== 'object') return '';
    var mf = manifestOf();
    if (mf && mf.entry && typeof mf.entry.map === 'string' && b.maps[mf.entry.map]) {
      return mf.entry.map;
    }
    for (var id in b.maps) {
      if (Object.prototype.hasOwnProperty.call(b.maps, id) && b.maps[id]) return id;
    }
    return '';
  }

  function normalizeState(gState) {
    var src = (gState && typeof gState === 'object') ? gState : {};
    var mapId = (typeof src.map === 'string' && src.map) ? src.map : defaultMapId();
    if (src.map === mapId) return src;
    var out = {};
    for (var k in src) {
      if (Object.prototype.hasOwnProperty.call(src, k)) out[k] = src[k];
    }
    out.map = mapId;
    if (!out.flags || typeof out.flags !== 'object') out.flags = {};
    if (!out.items || typeof out.items !== 'object') out.items = {};
    if (!out.won || typeof out.won !== 'object') out.won = {};
    return out;
  }

  function mapForState(gState) {
    var b = bookOf();
    if (!b || !b.maps || typeof b.maps !== 'object') return null;
    var id = (gState && typeof gState.map === 'string' && gState.map) ? gState.map : defaultMapId();
    return id ? (b.maps[id] || null) : null;
  }

  /* ------------------------------------------------------------------ */
  /*  shared palette                                                     */
  /* ------------------------------------------------------------------ */
  var COL = {
    outline: '#161a2c',
    grassD: '#2c7d4c', grass: '#3f9c56', grassL: '#78cf6e', grassHi: '#a4e27f',
    sandD: '#c59a63', sand: '#e6c387', sandL: '#f7e2b0',
    foam: '#e6fbff', white: '#ffffff', shallow: '#4fb4cf', shallowD: '#2c8ab6',
    woodD: '#3a2118', wood: '#6a4029', woodL: '#a2683d', woodHi: '#dba469',
    rope: '#e9d3a0', ropeD: '#7f5a37', ropeL: '#fff0c4'
  };

  /* ------------------------------------------------------------------ */
  /*  terrain tiles (pre-rendered)                                       */
  /* ------------------------------------------------------------------ */
  var TILES = null, TILES_LIT = null;

  function paintGrass(g, v) {
    var bases = ['#3f9c56', '#399252', '#43a25a', '#3a9654'];
    P(g, 0, 0, 16, 16, bases[v % 4]);
    var i;
    for (i = 0; i < 4; i++) {
      var px = Math.floor(hash(i, v, 11) * 15), py = Math.floor(hash(i, v, 12) * 15);
      P(g, px, py, 2, 1, '#348a50');
    }
    for (i = 0; i < 8; i++) {
      var x = Math.floor(hash(i, v, 21) * 15), y = 1 + Math.floor(hash(i, v, 22) * 13);
      if (i % 3 === 0) { P(g, x, y + 1, 1, 2, '#287a49'); P(g, x + 1, y, 1, 1, '#63c46a'); }
      else if (i % 3 === 1) { P(g, x, y, 1, 2, '#74cd6c'); P(g, x + 1, y + 1, 1, 1, '#8fdc78'); }
      else { P(g, x, y, 1, 1, '#2c804c'); }
    }
    if (v === 5) { P(g, 9, 3, 1, 1, '#8fdc78'); P(g, 10, 4, 1, 1, '#8fdc78'); P(g, 2, 11, 1, 2, '#63c46a'); }
    if (v === 6) {
      P(g, 4, 5, 1, 1, '#ffe36e'); P(g, 4, 4, 1, 1, '#fff7c4'); P(g, 3, 5, 1, 1, '#ffd24a');
      P(g, 12, 11, 1, 1, '#fff6e8'); P(g, 11, 10, 1, 1, '#fff6e8'); P(g, 12, 10, 1, 1, '#ffe36e');
    }
    if (v === 7) {
      P(g, 10, 6, 1, 1, '#ffb1c8'); P(g, 9, 7, 1, 1, '#ff8fb0'); P(g, 10, 7, 1, 1, '#fff0d0');
      P(g, 3, 12, 1, 1, '#c4a6ff'); P(g, 4, 11, 1, 1, '#e3d2ff');
    }
  }

  function paintSand(g, v) {
    var bases = ['#e6c387', '#e2bd80', '#e8c88e'];
    P(g, 0, 0, 16, 16, bases[v % 3]);
    var i;
    for (i = 0; i < 9; i++) {
      var x = Math.floor(hash(i, v, 31) * 15), y = Math.floor(hash(i, v, 32) * 15);
      P(g, x, y, 1, 1, i % 3 === 0 ? '#c9a069' : (i % 3 === 1 ? '#f7e2b0' : '#d3ab72'));
    }
    var yy = 3 + Math.floor(hash(v, 9, 33) * 8);
    P(g, (v * 3) % 8, yy, 5, 1, '#cba36c');
    P(g, 1 + (v * 5) % 8, yy + 6, 4, 1, '#f5dfab');
    if (v % 2 === 0) {
      P(g, 10, 11, 2, 1, '#a8927a'); P(g, 11, 10, 1, 2, '#b9a58c'); P(g, 10, 12, 2, 1, '#8d7b6a');
    }
    if (v === 4) { P(g, 3, 4, 2, 2, '#fff3da'); P(g, 4, 4, 1, 1, '#f0cfa0'); }
    if (v === 5) { P(g, 6, 8, 3, 1, '#d8b178'); P(g, 7, 9, 2, 1, '#f8e4b4'); }
  }

  var ROADSTONE = [
    ['#d9b77e', '#f3dfb0', '#ab8554'],
    ['#e8c993', '#fbecc6', '#b99462'],
    ['#cfa873', '#edd5a2', '#9f794d'],
    ['#dcb983', '#f6e3b6', '#b08a58']
  ];
  function drawRoadStone(g, x, y, w, c) {
    rrectPx(g, x, y, w, 3, c[0]);
    P(g, x + 1, y, Math.max(1, w - 2), 1, c[1]);
    P(g, x + 1, y + 2, Math.max(1, w - 2), 1, c[2]);
  }
  function paintRoad(g, v) {
    /* small warm flagstones set in packed earth */
    P(g, 0, 0, 16, 16, '#6f5540');
    for (var row = 0; row < 4; row++) {
      var y = row * 4;
      var offset = (v * 3 + row * 2) % 5;
      for (var x = -offset; x < 16;) {
        var w = 4 + Math.floor(hash(v, row, x + 20, 51) * 2);
        var c = ROADSTONE[Math.floor(hash(v, row, x + 30, 52) * ROADSTONE.length)];
        drawRoadStone(g, x, y, w, c);
        if (x < 0) drawRoadStone(g, x + 16, y, w, c);
        if (x + w > 16) drawRoadStone(g, x - 16, y, w, c);
        x += w + 1;
      }
    }
    if (v === 1) { P(g, 0, 7, 2, 1, '#6da05c'); P(g, 14, 3, 1, 1, '#6da05c'); }
    if (v === 4) { P(g, 5, 0, 2, 1, '#8a6a4e'); P(g, 11, 15, 2, 1, '#6da05c'); }
    if (v === 6) { P(g, 7, 8, 2, 1, '#6f5540'); P(g, 2, 12, 1, 1, '#5e4836'); }
  }

  var COBBLE = [
    ['#879cae', '#b3c5d1', '#5b6f85'],
    ['#94a9b8', '#bccbd6', '#697d92'],
    ['#788da0', '#a3b7c6', '#51647a'],
    ['#a6bac4', '#cddae1', '#788ca0'],
    ['#8fa4ae', '#b9cad2', '#63788b']
  ];
  function drawCobble(g, x, y, w, h, c) {
    if (w < 2 || h < 2) return;
    rrectPx(g, x, y, w, h, c[0]);
    P(g, x + 1, y + 1, Math.max(1, w - 2), 1, c[1]);
    P(g, x + 1, y + h - 2, Math.max(1, w - 2), 1, c[2]);
  }
  function paintPlaza(g, v) {
    P(g, 0, 0, 16, 16, '#3d4c60');
    for (var row = 0; row < 3; row++) {
      var y = row * 5;
      var h = row === 2 ? 5 : 4;
      var offset = (v * 3 + row * 2) % 6;
      for (var x = -offset; x < 16;) {
        var w = 5 + Math.floor(hash(v, row, x + 20, 1) * 2);
        var ci = Math.floor(hash(v, row, x + 30, 2) * COBBLE.length);
        var c = COBBLE[ci];
        drawCobble(g, x, y, w, h, c);
        if (x < 0) drawCobble(g, x + 16, y, w, h, c);
        if (x + w > 16) drawCobble(g, x - 16, y, w, h, c);
        x += w + 1;
      }
    }
    if (v === 2) { P(g, 6, 4, 2, 1, '#5b7a5a'); }
    if (v === 6) { P(g, 12, 14, 2, 1, '#5b7a5a'); P(g, 2, 9, 1, 1, '#7a6a58'); }
  }

  function paintDock(g, v) {
    var planks = ['#c98c55', '#c0824d', '#d0945c', '#bc7d49'];
    for (var r = 0; r < 4; r++) {
      var y = r * 4;
      P(g, 0, y, 16, 3, planks[(r + v) % 4]);
      P(g, 0, y, 16, 1, '#e5b277');
      P(g, 0, y + 3, 16, 1, '#6b432b');
      var gx = Math.floor(hash(v, r, 41) * 10);
      P(g, gx + 1, y + 1, 3, 1, '#a96a3f');
      P(g, (gx + 7) % 13, y + 2, 2, 1, '#8e5533');
      if ((r + v) % 2 === 0) {
        P(g, 2, y + 1, 1, 1, '#f6d596'); P(g, 2, y + 2, 1, 1, '#7a4b2e');
        P(g, 12, y + 1, 1, 1, '#f6d596');
      } else {
        P(g, 7, y + 1, 1, 1, '#f6d596'); P(g, 7, y + 2, 1, 1, '#7a4b2e');
      }
      if (hash(v, r, 42) > 0.45) {
        var jx = 4 + Math.floor(hash(v, r, 43) * 8);
        P(g, jx, y, 1, 3, '#7c4c2f');
      }
    }
  }

  /*  Tile painters: every village terrain art is driven by map tile data.     */
  function paintDirt(g, v) {
    var bases = ['#9a7a55', '#94734e', '#a0805a'];
    P(g, 0, 0, 16, 16, bases[v % 3]);
    for (var i = 0; i < 9; i++) {
      var x = Math.floor(hash(i, v, 61) * 15), y = Math.floor(hash(i, v, 62) * 15);
      P(g, x, y, 1, 1, i % 3 === 0 ? '#b39268' : (i % 3 === 1 ? '#7d6042' : '#c2a377'));
    }
    if (v % 2 === 0) { P(g, 3, 4, 2, 1, '#c2a377'); P(g, 10, 11, 2, 2, '#856747'); P(g, 11, 10, 1, 1, '#b99a70'); }
    if (v % 3 === 1) { P(g, 2, 12, 3, 1, '#7d6042'); P(g, 8, 3, 2, 1, '#b39268'); }
  }

  function paintPath(g, v) {
    /* worn trail: packed earth with a soft grassy fringe */
    P(g, 0, 0, 16, 16, '#b39060');
    P(g, 1, 0, 14, 16, '#bd9a68');
    for (var i = 0; i < 7; i++) {
      var x = 1 + Math.floor(hash(i, v, 63) * 13), y = Math.floor(hash(i, v, 64) * 15);
      P(g, x, y, 2, 1, i % 2 ? '#d1b27f' : '#96764c');
    }
    if (v % 4 === 0) { P(g, 2, 3, 2, 2, '#a8895a'); P(g, 10, 9, 2, 1, '#d8bc8a'); }
    if (v % 4 === 1) { P(g, 11, 2, 2, 1, '#6da05c'); P(g, 0, 8, 1, 2, '#6da05c'); }
    if (v % 4 === 2) { P(g, 5, 12, 2, 1, '#8c6c46'); P(g, 13, 6, 1, 2, '#6da05c'); }
    if (v % 4 === 3) { P(g, 0, 0, 2, 1, '#6da05c'); P(g, 14, 14, 2, 1, '#6da05c'); }
  }

  function paintShore(g, v) {
    paintSand(g, v + 1);
    P(g, 0, 0, 16, 1, '#d9b77e');
    if (v % 2 === 0) { P(g, 3, 5, 2, 1, '#b99a70'); P(g, 11, 10, 1, 1, '#8d7b6a'); P(g, 4, 13, 2, 1, '#f8e4b4'); }
    if (v % 3 === 0) { P(g, 12, 3, 2, 1, '#6da05c'); P(g, 7, 8, 1, 2, '#d8b178'); }
    if (v % 5 === 0) { P(g, 2, 10, 2, 2, '#fff3da'); P(g, 2, 10, 1, 1, '#f0cfa0'); }
  }

  function paintCobble(g, v) {
    /* smaller worn cobbles for paths and yards */
    P(g, 0, 0, 16, 16, '#5a6b7d');
    for (var r = 0; r < 4; r++) {
      var y = r * 4, off = (v + r * 3) % 5;
      for (var x = -off; x < 16;) {
        var w = 4 + Math.floor(hash(v, r, x + 70, 1) * 2);
        var c = COBBLE[Math.floor(hash(v, r, x + 71, 2) * COBBLE.length)];
        drawCobble(g, x, y, w, 4, c);
        if (x < 0) drawCobble(g, x + 16, y, w, 4, c);
        if (x + w > 16) drawCobble(g, x - 16, y, w, 4, c);
        x += w + 1;
      }
    }
    if (v === 2) { P(g, 5, 9, 3, 1, '#6f5540'); P(g, 12, 2, 2, 1, '#6da05c'); }
  }

  function paintPlank(g, v) {
    var cols = ['#7a4c2e', '#70452a', '#855532', '#6a4027'];
    for (var r = 0; r < 4; r++) {
      var y = r * 4;
      P(g, 0, y, 16, 4, cols[(r + v) % 4]);
      P(g, 0, y, 16, 1, '#a2683d');
      P(g, 0, y + 3, 16, 1, '#3a2118');
      var jx = Math.floor(hash(v, r, 72) * 12);
      P(g, jx + 1, y + 1, 1, 2, '#4a2c1a');
      if ((r + v) % 2 === 0) { P(g, 3, y + 1, 1, 1, '#f6d596'); P(g, 11, y + 2, 1, 1, '#d1995d'); }
      else { P(g, 8, y + 1, 1, 1, '#e5b277'); }
    }
  }

  function paintFloor(g, v) {
    P(g, 0, 0, 16, 16, '#b98a58');
    for (var r = 0; r < 4; r++) {
      var y = r * 4;
      P(g, 0, y, 16, 3, (r + v) % 2 ? '#c99a66' : '#bd8e5b');
      P(g, 0, y, 16, 1, '#e3bd8a');
      P(g, 0, y + 3, 16, 1, '#8f6440');
      var off = ((r + v) % 2) * 8;
      P(g, off + 3, y, 1, 4, '#8f6440');
    }
    if (v % 3 === 0) { P(g, 2, 2, 1, 2, '#8f6440'); P(g, 11, 10, 2, 1, '#8f6440'); }
  }

  function paintStone(g, v) {
    paintCobble(g, v + 2);
    if (v % 2 === 0) { P(g, 0, 0, 16, 1, '#c2d0d8'); }
  }

  function paintWall(g, v) {
    P(g, 0, 0, 16, 16, '#252f44');
    for (var r = 0; r < 4; r++) {
      var y = r * 4, off = (r % 2) ? 0 : 4;
      for (var x = -off; x < 16; x += 8) {
        P(g, x + 1, y + 1, 7, 3, (r + v + (x >> 3)) % 2 ? '#46546e' : '#3c4961');
        P(g, x + 1, y + 1, 7, 1, '#63789a');
        if (x >= 0 && x + 7 <= 16) P(g, x, y + 1, 1, 3, '#1c2538');
      }
      P(g, 0, y, 16, 1, '#182033');
    }
  }

  function paintBlock(g, v) {
    P(g, 0, 0, 16, 16, '#1d273b');
    P(g, 1, 1, 14, 6, v % 2 ? '#3b4963' : '#34415a');
    P(g, 1, 1, 14, 1, '#647898');
    P(g, 1, 8, 14, 7, v % 2 ? '#2f3b52' : '#29354b');
    P(g, 1, 8, 14, 1, '#52657f');
    if (v % 3 === 0) { P(g, 5, 11, 3, 1, '#3f8f5c'); P(g, 6, 10, 1, 2, '#3f8f5c'); }
  }

  function paintRug(g, v) {
    P(g, 0, 0, 16, 16, '#7a2f3c');
    P(g, 1, 1, 14, 14, '#9c3b46');
    P(g, 1, 1, 14, 1, '#e0b04a'); P(g, 1, 14, 14, 1, '#e0b04a');
    P(g, 1, 1, 1, 14, '#e0b04a'); P(g, 14, 1, 1, 14, '#e0b04a');
    P(g, 3, 4, 10, 1, '#c98b55'); P(g, 3, 11, 10, 1, '#c98b55');
    var cx = 8, cy = 8;
    if (v % 2 === 0) { P(g, cx - 2, cy - 2, 4, 4, '#d9b25c'); P(g, cx - 1, cy - 1, 2, 2, '#fff0b0'); }
    else { linePx(g, 4, 4, 11, 11, '#d9b25c'); linePx(g, 11, 4, 4, 11, '#d9b25c'); }
  }

  function paintFence(g, v) {
    paintGrass(g, v);
    P(g, 0, 6, 16, 2, '#6a4029'); P(g, 0, 6, 16, 1, '#a2683d');
    P(g, 0, 10, 16, 2, '#5a3522'); P(g, 0, 10, 16, 1, '#8a5a36');
    P(g, 2, 3, 2, 11, '#3a2118'); P(g, 3, 3, 1, 11, '#8a5a36');
    P(g, 12, 3, 2, 11, '#3a2118'); P(g, 13, 3, 1, 11, '#a2683d');
    P(g, 2, 9, 12, 1, '#3a2118');
  }

  function paintHill(g, v) {
    paintGrass(g, v + 2);
    P(g, 1, 4, 7, 1, '#8fdc78'); P(g, 2, 5, 4, 1, '#63c46a');
    P(g, 8, 10, 6, 1, '#287a49'); P(g, 10, 9, 3, 1, '#78cf6e');
    if (v % 2 === 0) { P(g, 11, 2, 2, 2, '#fff6e8'); P(g, 10, 3, 1, 1, '#ffe36e'); }
  }

  function paintFlowersTile(g, v) {
    paintGrass(g, v);
    var cols = ['#ff7a9c', '#ffe06a', '#fff8e8', '#b78cff', '#ff8f6e'];
    for (var i = 0; i < 4; i++) {
      var x = 1 + Math.floor(hash(i, v, 75) * 12), y = 2 + Math.floor(hash(i, v, 76) * 11);
      var c = cols[(i + v) % cols.length];
      P(g, x, y + 1, 1, 2, '#2f7a4b');
      P(g, x, y, 2, 1, c);
      P(g, x, y + 1, 1, 1, '#fff3d4');
    }
  }

  function paintTreeBase(g, v) {
    paintGrass(g, v);
  }

  function paintMountain(g, v) {
    P(g, 0, 0, 16, 16, '#556074');
    for (var r = 0; r < 16; r++) {
      var half = Math.max(1, Math.round((r / 15) * 8));
      P(g, 8 - half, r, half * 2, 1, r < 5 ? '#8a99ad' : (r < 11 ? '#69778e' : '#48546a'));
      P(g, 8 - half, r, Math.max(1, Math.round(half * 0.7)), 1, r < 5 ? '#c4d0dc' : '#7d8da3');
      P(g, 8 + Math.round(half * 0.45), r, Math.max(1, Math.round(half * 0.55)), 1, '#313c52');
    }
    if (v % 2 === 0) { P(g, 7, 3, 2, 1, '#eef5fa'); P(g, 6, 4, 1, 1, '#dbe4ec'); }
    if (v % 3 === 0) { P(g, 3, 13, 3, 2, '#3f8f5c'); P(g, 4, 12, 1, 1, '#6fc47a'); }
  }

  function paintBridge(g, v) {
    /* sturdy plank bridge tile spanning water */
    P(g, 0, 0, 16, 16, '#1b5c91');
    P(g, 0, 1, 16, 14, '#7a4c2e');
    for (var r = 0; r < 4; r++) {
      var y = 1 + r * 4;
      P(g, 0, y, 16, 3, (r + v) % 2 ? '#93603a' : '#875733');
      P(g, 0, y, 16, 1, '#c98b55');
      P(g, 0, y + 3, 16, 1, '#3a2118');
    }
    P(g, 0, 0, 16, 2, '#4a2c1a'); P(g, 0, 0, 16, 1, '#a2683d');
    P(g, 0, 14, 16, 2, '#3a2118');
    P(g, 2, 0, 2, 16, '#5a3522'); P(g, 12, 0, 2, 16, '#5a3522');
  }

  function paintBroken(g, v) {
    P(g, 0, 0, 16, 16, '#1b5c91');
    P(g, 0, 2, 7, 12, '#875733');
    P(g, 0, 2, 7, 1, '#c98b55');
    P(g, 0, 4, 7, 1, '#3a2118');
    P(g, 11, 4, 5, 10, '#70452a');
    P(g, 11, 4, 5, 1, '#c98b55');
    P(g, 11, 8, 5, 1, '#3a2118');
    linePx(g, 8, 5, 10, 9, '#4a2c1a');
    linePx(g, 9, 11, 11, 14, '#3a2118');
    P(g, 4, 9, 3, 1, '#e6fbff'); P(g, 10, 12, 3, 1, '#57b6cf');
  }

  function paintRiver(g, v) {
    P(g, 0, 0, 16, 16, '#246f9a');
    P(g, 0, 4, 16, 2, '#1d5f88'); P(g, 2, 10, 12, 1, '#4aa6c4'); P(g, 8, 14, 6, 1, '#7fd4e4');
    if (v % 2 === 0) { P(g, 4, 6, 4, 1, '#53b5cf'); P(g, 10, 2, 3, 1, '#8fe3ed'); }
  }

  function buildTiles() {
    TILES = { grass: [], sand: [], road: [], plaza: [], dock: [] };
    var counts = {
      grass: 8, sand: 6, road: 8, plaza: 8, dock: 6,
      dirt: 5, path: 6, shore: 6, cobble: 6, pier: 6, plank: 5,
      floor: 5, stone: 6, wall: 5, block: 5, rug: 4, fence: 4,
      hill: 4, flowers: 6, tree: 4, mountain: 5, bridge: 4, broken: 4,
      river: 4
    };
    var painters = {
      grass: paintGrass, sand: paintSand, road: paintRoad, plaza: paintPlaza, dock: paintDock,
      dirt: paintDirt, path: paintPath, shore: paintShore, cobble: paintCobble, pier: paintDock,
      plank: paintPlank, floor: paintFloor, stone: paintStone, wall: paintWall, block: paintBlock,
      rug: paintRug, fence: paintFence, hill: paintHill, flowers: paintFlowersTile, tree: paintTreeBase,
      mountain: paintMountain, bridge: paintBridge, broken: paintBroken, river: paintRiver
    };
    for (var type in counts) {
      if (!Object.prototype.hasOwnProperty.call(counts, type)) continue;
      TILES[type] = [];
      for (var v = 0; v < counts[type]; v++) {
        var c = mkCanvas(16, 16), g = c.getContext('2d');
        painters[type](g, v);
        TILES[type].push(c);
      }
    }
    TILES_LIT = {};
    for (var lt in TILES) {
      if (Object.prototype.hasOwnProperty.call(TILES, lt)) TILES_LIT[lt] = warmGradeList(TILES[lt]);
    }
  }

  /* ------------------------------------------------------------------ */
  /*  animated sea (16 looping 64x64 frames, two palettes)               */
  /* ------------------------------------------------------------------ */
  var WATER_FRAMES = 16;
  var WAVE_DEFS = (function () {
    var list = [], r = rng(9917);
    for (var i = 0; i < 34; i++) {
      var y = 3 + Math.floor(r() * 54);
      var len = 2 + Math.floor(r() * 5);
      var kind = r() < 0.2 ? 2 : (r() < 0.6 ? 1 : 0);
      list.push({ x: Math.floor(r() * 64), y: y, len: len, kind: kind, ph: Math.floor(r() * WATER_FRAMES) });
    }
    return list;
  })();

  function drawWaterFrame(g, f, lit) {
    var base, patch, shadow, mid, light, crest, spark;
    if (lit) {
      base = '#1e90ad'; patch = '#187f9f'; shadow = '#106c90';
      mid = '#45b8cf'; light = '#8ce3e4'; crest = '#d7fbf2'; spark = '#fff6c8';
    } else {
      base = '#1b5c91'; patch = '#185488'; shadow = '#124a7b';
      mid = '#2b7fb4'; light = '#5fb6dd'; crest = '#a6e6f5'; spark = '#e9fcff';
    }
    P(g, 0, 0, 64, 64, base);
    P(g, 0, 10, 64, 2, patch);
    P(g, 0, 28, 64, 2, patch);
    P(g, 0, 46, 64, 2, patch);
    P(g, 6, 20, 18, 1, patch); P(g, 40, 38, 16, 1, patch); P(g, 22, 58, 20, 1, patch);
    for (var i = 0; i < WAVE_DEFS.length; i++) {
      var wdef = WAVE_DEFS[i];
      var x = (wdef.x + f * 4) % 64;
      var y = wdef.y;
      var len = wdef.len;
      var offs = [0];
      if (x + len > 64) offs.push(-64);
      if (x < 0) offs.push(64);
      for (var o = 0; o < offs.length; o++) {
        var xx = x + offs[o];
        if (wdef.kind === 0) {
          P(g, xx + 1, y + 1, len, 1, shadow);
          P(g, xx, y, len, 1, mid);
          P(g, xx + 1, y - 1, Math.max(1, len - 2), 1, light);
          P(g, xx + len - 2, y - 1, 1, 1, crest);
        } else if (wdef.kind === 1) {
          P(g, xx, y, len, 1, light);
          P(g, xx + 1, y - 1, Math.max(1, len - 2), 1, crest);
          P(g, xx + 1, y + 1, Math.max(1, len - 1), 1, mid);
        } else {
          if ((f + wdef.ph) % 5 !== 0) {
            P(g, xx, y, 1, 1, spark);
            if ((f + wdef.ph) % 3 === 0) { P(g, xx - 1, y, 1, 1, light); P(g, xx + 1, y, 1, 1, light); }
          }
        }
      }
    }
  }

  var WATER = {};
  function getWaterFrames(lit) {
    var key = lit ? 'lit' : 'dark';
    if (WATER[key]) return WATER[key];
    var frames = [];
    for (var f = 0; f < WATER_FRAMES; f++) {
      var c = mkCanvas(64, 64), g = c.getContext('2d');
      drawWaterFrame(g, f, lit);
      frames.push(c);
    }
    WATER[key] = frames;
    return frames;
  }

  /* ------------------------------------------------------------------ */
  /*  Aldric — 16 x 24 directional frames, scarlet cape, steel & gold    */
  /* ------------------------------------------------------------------ */
  var AC = {
    o: '#161a2c', C: '#d8343e', c: '#ff6a55', d: '#9c2038', D: '#6e1730',
    H: '#7a4526', h: '#b9793d', k: '#4d2b1c', s: '#f6cc9e', S: '#cd9468', e: '#20233a',
    a: '#eef4f7', A: '#bccbd8', g: '#7c90a6', G: '#53657f',
    t: '#2f4f8c', t2: '#4470b4', T: '#1e3461', y: '#ffd05a', Y: '#c08a32',
    b: '#5c3a2c', bL: '#8a5a3c', B: '#2f1d20'
  };
  var ALDRIC = null;

  function fillSpan(g, L, R, y, outline, main) {
    P(g, L, y, R - L + 1, 1, outline);
    if (R - L >= 2) P(g, L + 1, y, R - L - 1, 1, main);
  }
  function drawAldricDown(g, f) {
    var spans;
    if (f === 0) {
      spans = {
        8: [3, 12], 9: [2, 13], 10: [2, 13], 11: [1, 14], 12: [1, 14], 13: [2, 13],
        14: [2, 13], 15: [2, 13], 16: [1, 14], 17: [1, 14], 18: [2, 13], 19: [3, 12]
      };
    } else if (f === 1) {
      spans = {
        8: [3, 12], 9: [2, 13], 10: [2, 13], 11: [1, 14], 12: [1, 14], 13: [1, 14],
        14: [1, 14], 15: [1, 14], 16: [0, 13], 17: [0, 13], 18: [1, 13], 19: [1, 12], 20: [2, 10]
      };
    } else {
      spans = {
        8: [3, 12], 9: [2, 13], 10: [2, 13], 11: [1, 14], 12: [1, 14], 13: [2, 13],
        14: [2, 13], 15: [2, 13], 16: [2, 15], 17: [2, 15], 18: [2, 14], 19: [3, 14], 20: [5, 13]
      };
    }
    /* billowing cloak behind the body */
    for (var y = 8; y <= 20; y++) {
      var s = spans[y];
      if (!s) continue;
      P(g, s[0], y, s[1] - s[0] + 1, 1, AC.o);
      if (s[1] - s[0] >= 2) {
        var col = AC.C;
        if (y >= 19) col = AC.d;
        P(g, s[0] + 1, y, s[1] - s[0] - 1, 1, col);
        if (y >= 9 && y <= 17) {
          P(g, s[0] + 1, y, 1, 1, y <= 13 ? AC.c : AC.C);
          P(g, s[1] - 1, y, 1, 1, AC.d);
        }
        if (y === 11 || y === 12) P(g, s[0] + 2, y, 2, 1, AC.c);
        if (y === 16 || y === 17) P(g, s[0] + 2, y, 1, 1, AC.d);
      }
    }
    /* legs */
    function leg(x, top, bootTop, sole, trouser, tHi) {
      P(g, x, top, 2, bootTop - top, trouser);
      P(g, x, top, 1, bootTop - top, tHi);
      P(g, x - 1, bootTop, 3, sole - bootTop + 1, AC.b);
      P(g, x - 1, bootTop, 3, 1, AC.bL);
      P(g, x - 1, bootTop, 1, 1, AC.o);
      P(g, x + 1, bootTop, 1, 1, AC.o);
      P(g, x - 1, sole, 3, 1, AC.o);
    }
    if (f === 0) {
      leg(5, 18, 21, 23, AC.T, AC.t);
      leg(9, 18, 21, 23, AC.T, AC.t);
    } else if (f === 1) {
      leg(5, 18, 20, 22, AC.T, AC.t);
      leg(9, 18, 21, 23, AC.T, AC.t);
      P(g, 5, 23, 2, 1, AC.o);
    } else {
      leg(5, 18, 21, 23, AC.T, AC.t);
      leg(9, 18, 20, 22, AC.T, AC.t);
      P(g, 9, 23, 2, 1, AC.o);
    }
    /* tunic skirt */
    P(g, 4, 16, 8, 3, AC.t);
    P(g, 5, 16, 1, 3, AC.t2);
    P(g, 10, 16, 2, 3, AC.T);
    P(g, 7, 17, 2, 2, AC.T);
    P(g, 4, 18, 8, 1, AC.T);
    P(g, 4, 18, 1, 1, AC.y); P(g, 11, 18, 1, 1, AC.y);
    /* arms + pauldrons */
    P(g, 3, 10, 2, 4, AC.A); P(g, 3, 10, 1, 2, AC.a); P(g, 3, 14, 2, 2, AC.g); P(g, 3, 15, 2, 1, AC.G);
    P(g, 11, 10, 2, 4, AC.A); P(g, 12, 10, 1, 4, AC.g); P(g, 11, 14, 2, 2, AC.G);
    P(g, 3, 9, 10, 2, AC.A);
    P(g, 4, 9, 3, 1, AC.a); P(g, 9, 9, 2, 1, AC.a);
    P(g, 3, 10, 1, 1, AC.g); P(g, 12, 10, 1, 1, AC.g);
    /* breastplate */
    P(g, 5, 10, 6, 5, AC.A);
    P(g, 5, 10, 2, 4, AC.a);
    P(g, 6, 11, 2, 2, AC.a);
    P(g, 9, 11, 2, 3, AC.g);
    P(g, 7, 12, 1, 2, AC.G);
    P(g, 5, 14, 6, 1, AC.g);
    P(g, 7, 10, 2, 2, AC.y);
    P(g, 7, 10, 1, 1, '#fff0b0'); P(g, 8, 11, 1, 1, AC.Y);
    /* belt */
    P(g, 4, 15, 8, 1, AC.B);
    P(g, 4, 15, 1, 1, AC.b); P(g, 11, 15, 1, 1, AC.b);
    P(g, 7, 15, 2, 1, AC.y);
    /* head */
    P(g, 5, 1, 6, 1, AC.k);
    P(g, 4, 2, 8, 3, AC.H);
    P(g, 6, 2, 3, 1, AC.h);
    P(g, 5, 3, 3, 1, AC.h);
    P(g, 10, 3, 2, 2, AC.k);
    P(g, 4, 4, 1, 2, AC.k); P(g, 11, 4, 1, 2, AC.k);
    P(g, 5, 5, 6, 1, AC.s);
    P(g, 5, 6, 6, 1, AC.s);
    P(g, 6, 6, 1, 1, AC.e); P(g, 9, 6, 1, 1, AC.e);
    P(g, 5, 7, 6, 1, AC.s);
    P(g, 5, 7, 1, 1, AC.S); P(g, 10, 7, 1, 1, AC.S);
    P(g, 7, 7, 2, 1, AC.S);
    P(g, 4, 7, 1, 1, AC.k); P(g, 11, 7, 1, 1, AC.k);
    P(g, 6, 8, 4, 1, AC.S);
    P(g, 5, 8, 1, 1, AC.k); P(g, 10, 8, 1, 1, AC.k);
    /* cape collar clasp */
    P(g, 7, 9, 2, 1, AC.y);
  }

  function drawAldricUp(g, f) {
    var spans;
    if (f === 0) {
      spans = {
        8: [4, 11], 9: [3, 12], 10: [2, 13], 11: [2, 13], 12: [2, 13], 13: [2, 13],
        14: [2, 13], 15: [1, 14], 16: [1, 14], 17: [2, 13], 18: [2, 13], 19: [3, 12], 20: [6, 9]
      };
    } else if (f === 1) {
      spans = {
        8: [4, 11], 9: [3, 12], 10: [2, 13], 11: [2, 13], 12: [2, 13], 13: [2, 13],
        14: [1, 13], 15: [0, 13], 16: [0, 12], 17: [0, 12], 18: [1, 11], 19: [1, 9], 20: [2, 7], 21: [3, 5]
      };
    } else {
      spans = {
        8: [4, 11], 9: [3, 12], 10: [2, 13], 11: [2, 13], 12: [2, 13], 13: [2, 13],
        14: [2, 14], 15: [2, 15], 16: [3, 15], 17: [3, 15], 18: [4, 14], 19: [6, 14], 20: [8, 13], 21: [10, 12]
      };
    }
    /* boots first (behind cape hem) */
    function boot(x, top, sole, trouserTop) {
      P(g, x + 1, trouserTop, 2, top - trouserTop, AC.T);
      P(g, x, top, 3, sole - top + 1, AC.b);
      P(g, x, top, 3, 1, AC.bL);
      P(g, x, top, 1, 1, AC.o); P(g, x + 2, top, 1, 1, AC.o);
      P(g, x, sole, 3, 1, AC.o);
    }
    if (f === 0) { boot(4, 21, 23, 19); boot(9, 21, 23, 19); }
    else if (f === 1) { boot(4, 20, 22, 19); boot(9, 21, 23, 19); }
    else { boot(4, 21, 23, 19); boot(9, 20, 22, 19); }
    /* the great scarlet cloak */
    for (var y = 8; y <= 21; y++) {
      var s = spans[y];
      if (!s) continue;
      P(g, s[0], y, s[1] - s[0] + 1, 1, AC.o);
      if (s[1] - s[0] >= 2) {
        var col = AC.C;
        if (y >= 18) col = AC.d;
        P(g, s[0] + 1, y, s[1] - s[0] - 1, 1, col);
        if (y >= 9 && y <= 17) {
          P(g, s[0] + 1, y, 1, 1, AC.c);
          P(g, s[1] - 1, y, 1, 1, AC.d);
        }
        if (y >= 10 && y <= 15) {
          P(g, s[0] + 2, y, 2, 1, y <= 12 ? AC.c : AC.C);
        }
        if (y >= 12 && y <= 19) {
          var foldX = 10 + (y > 16 ? 1 : 0);
          if (foldX < s[1]) P(g, foldX, y, 1, 1, AC.d);
        }
        if (y >= 13 && y <= 18) P(g, s[0] + 4, y, 1, 1, AC.d);
        if (y >= 19) P(g, s[0] + 2, y, Math.max(1, s[1] - s[0] - 4), 1, AC.D);
      }
    }
    /* shoulder caps and arms */
    P(g, 2, 8, 3, 2, AC.A); P(g, 2, 8, 2, 1, AC.a);
    P(g, 11, 8, 3, 2, AC.A); P(g, 12, 8, 2, 1, AC.a);
    P(g, 1, 10, 2, 4, AC.A); P(g, 1, 10, 1, 2, AC.a); P(g, 1, 14, 2, 2, AC.g);
    P(g, 13, 10, 2, 4, AC.A); P(g, 14, 10, 1, 4, AC.g); P(g, 13, 14, 2, 2, AC.G);
    P(g, 7, 9, 2, 1, AC.y);
    /* back of head */
    P(g, 5, 1, 6, 1, AC.k);
    P(g, 4, 2, 8, 5, AC.H);
    P(g, 6, 2, 3, 1, AC.h);
    P(g, 5, 3, 3, 1, AC.h);
    P(g, 4, 4, 2, 1, AC.h);
    P(g, 10, 3, 2, 4, AC.k);
    P(g, 9, 6, 2, 2, AC.k);
    P(g, 4, 6, 1, 2, AC.k);
    P(g, 5, 7, 1, 1, AC.s); P(g, 10, 7, 1, 1, AC.s);
    P(g, 6, 8, 4, 1, AC.S);
  }

  function drawAldricRight(g, f) {
    /* cape streaming behind (to the left) */
    var spans;
    if (f === 0) {
      spans = {
        8: [5, 9], 9: [4, 9], 10: [3, 9], 11: [2, 9], 12: [1, 9], 13: [1, 9], 14: [1, 9],
        15: [2, 9], 16: [2, 9], 17: [1, 8], 18: [1, 8], 19: [2, 8], 20: [4, 8]
      };
    } else if (f === 1) {
      spans = {
        8: [5, 9], 9: [4, 9], 10: [3, 9], 11: [2, 9], 12: [1, 9], 13: [1, 9], 14: [1, 9],
        15: [1, 9], 16: [0, 9], 17: [0, 8], 18: [0, 8], 19: [1, 8], 20: [2, 7], 21: [4, 7]
      };
    } else {
      spans = {
        8: [5, 9], 9: [4, 9], 10: [3, 9], 11: [2, 9], 12: [1, 9], 13: [1, 9], 14: [1, 9],
        15: [2, 9], 16: [1, 9], 17: [1, 8], 18: [2, 8], 19: [3, 8], 20: [4, 7]
      };
    }
    for (var y = 8; y <= 21; y++) {
      var s = spans[y];
      if (!s) continue;
      P(g, s[0], y, s[1] - s[0] + 1, 1, AC.o);
      if (s[1] - s[0] >= 2) {
        var col = AC.C;
        if (y >= 19) col = AC.d;
        P(g, s[0] + 1, y, s[1] - s[0] - 1, 1, col);
        if (y >= 9 && y <= 17) {
          P(g, s[0] + 1, y, 1, 1, y <= 14 ? AC.c : AC.C);
          P(g, s[1] - 1, y, 1, 1, AC.d);
        }
        if (y >= 10 && y <= 16) P(g, s[0] + 2, y, 1, 1, y <= 13 ? AC.c : AC.C);
        if (y === 12 || y === 18) P(g, s[0] + 1, y, 2, 1, AC.c);
        if (y >= 15 && y <= 19) P(g, 4, y, 1, 1, AC.d);
        if (y >= 20) P(g, s[0] + 1, y, Math.max(1, s[1] - s[0] - 2), 1, AC.D);
      }
    }
    /* legs */
    function sideLeg(tx, top, bx, bootTop, sole, hi) {
      P(g, tx, top, 2, bootTop - top, AC.T);
      P(g, tx, top, 1, bootTop - top, hi);
      P(g, bx, bootTop, 4, sole - bootTop + 1, AC.b);
      P(g, bx, bootTop, 4, 1, AC.bL);
      P(g, bx + 3, bootTop, 1, 1, AC.o);
      P(g, bx, sole, 4, 1, AC.o);
    }
    if (f === 0) {
      sideLeg(6, 18, 5, 21, 23, AC.T);
      sideLeg(9, 18, 9, 21, 23, AC.t);
    } else if (f === 1) {
      sideLeg(4, 19, 3, 21, 23, AC.T);
      sideLeg(9, 18, 10, 21, 23, AC.t);
    } else {
      sideLeg(6, 19, 6, 22, 23, AC.T);
      sideLeg(9, 18, 9, 20, 22, AC.t);
    }
    /* tunic skirt */
    P(g, 6, 16, 6, 3, AC.t);
    P(g, 6, 16, 1, 3, AC.T);
    P(g, 10, 16, 2, 3, AC.T);
    P(g, 6, 18, 6, 1, AC.T);
    P(g, 11, 18, 1, 1, AC.y);
    /* torso armour */
    P(g, 7, 10, 5, 5, AC.A);
    P(g, 8, 10, 2, 3, AC.a);
    P(g, 11, 11, 1, 3, AC.g);
    P(g, 7, 14, 5, 1, AC.g);
    P(g, 6, 15, 6, 1, AC.B);
    P(g, 11, 15, 1, 1, AC.y);
    P(g, 10, 10, 2, 1, AC.y);
    /* arm */
    if (f === 1) {
      P(g, 9, 11, 3, 3, AC.A); P(g, 9, 11, 1, 1, AC.a); P(g, 11, 13, 2, 2, AC.g); P(g, 12, 14, 1, 1, AC.G);
    } else if (f === 2) {
      P(g, 6, 11, 2, 3, AC.A); P(g, 7, 11, 1, 1, AC.a); P(g, 6, 13, 2, 2, AC.g); P(g, 6, 14, 1, 1, AC.G);
    } else {
      P(g, 8, 11, 2, 3, AC.A); P(g, 8, 11, 1, 1, AC.a); P(g, 9, 13, 2, 2, AC.g); P(g, 9, 14, 2, 1, AC.G);
    }
    /* belt pouch */
    P(g, 6, 15, 2, 2, AC.B); P(g, 6, 15, 1, 1, AC.bL);
    /* head in profile, facing right */
    P(g, 6, 1, 6, 1, AC.k);
    P(g, 5, 2, 8, 3, AC.H);
    P(g, 7, 2, 3, 1, AC.h);
    P(g, 6, 3, 3, 1, AC.h);
    P(g, 11, 3, 2, 1, AC.k);
    P(g, 4, 4, 7, 1, AC.H);
    P(g, 5, 4, 3, 1, AC.h);
    P(g, 11, 4, 2, 1, AC.s);
    P(g, 12, 4, 1, 3, AC.k);
    P(g, 4, 5, 3, 2, AC.H);
    P(g, 5, 5, 2, 1, AC.h);
    P(g, 7, 5, 1, 1, AC.k);
    P(g, 8, 5, 4, 1, AC.s);
    P(g, 11, 5, 1, 1, AC.e);
    P(g, 4, 6, 2, 1, AC.H);
    P(g, 6, 6, 1, 1, AC.k);
    P(g, 7, 6, 6, 1, AC.s);
    P(g, 8, 6, 2, 1, AC.S);
    P(g, 13, 6, 1, 1, AC.s); P(g, 14, 6, 1, 1, AC.k);
    P(g, 5, 7, 2, 1, AC.k);
    P(g, 7, 7, 6, 1, AC.s);
    P(g, 8, 7, 4, 1, AC.S);
    P(g, 13, 7, 1, 1, AC.k);
    P(g, 8, 8, 4, 1, AC.S);
    P(g, 7, 8, 1, 1, AC.k); P(g, 12, 8, 1, 1, AC.k);
  }

  function flipCanvas(src) {
    var c = mkCanvas(src.width, src.height), g = c.getContext('2d');
    g.translate(src.width, 0); g.scale(-1, 1); g.drawImage(src, 0, 0);
    return c;
  }

  function buildAldric() {
    var dirs = { down: drawAldricDown, up: drawAldricUp, right: drawAldricRight };
    ALDRIC = { down: [], up: [], right: [], left: [] };
    for (var d in dirs) {
      for (var f = 0; f < 3; f++) {
        var c = mkCanvas(16, 24), g = c.getContext('2d');
        dirs[d](g, f);
        ALDRIC[d].push(c);
      }
    }
    for (var i = 0; i < 3; i++) ALDRIC.left.push(flipCanvas(ALDRIC.right[i]));
  }

  /* ------------------------------------------------------------------ */
  /*  Elder Maren — hand-drawn every frame so her staff crystal glows    */
  /* ------------------------------------------------------------------ */
  function drawMaren(g, cx, footY, t, lit) {
    var ox = Math.round(cx) - 8, oy = Math.round(footY) - 30;
    function q(x, y, w, h, c) { P(g, ox + x, oy + y, w, h, c); }
    var ROBE = '#4a3a86', ROBE_L = '#6d5cb4', ROBE_D = '#2e2458', OUT = '#1b1738';
    var SHAWL = '#f1dfb2', SHAWL_L = '#fff4d2', SHAWL_D = '#c9ab7c';
    var HAIR = '#e3e6ef', HAIR_D = '#a7afc4', HAIR_K = '#6f7794';
    var SKIN = '#f0c49a', SKIN_D = '#c7936c', EYE = '#2a2340';
    var WOOD = '#7a4a2b', WOOD_L = '#a36a3c', WOOD_D = '#3c2216';
    var pulse = 0.5 + 0.5 * Math.sin(t * 3.4);
    var bright = pulse > 0.5;
    /* crystal halo */
    q(9, 2, 1, 1, bright ? '#9ff4ff' : '#2d7f9a');
    q(15, 2, 1, 1, bright ? '#9ff4ff' : '#2d7f9a');
    q(12, 0, 2, 1, bright ? '#d9fdff' : '#3a9fbd');
    q(10, 4, 1, 2, bright ? '#5fd6ea' : '#266f8a');
    q(15, 4, 1, 2, bright ? '#5fd6ea' : '#266f8a');
    if (pulse > 0.72) { q(10, 1, 1, 1, '#e6ffff'); q(14, 5, 1, 1, '#7de8f2'); q(8, 4, 1, 1, '#7de8f2'); }
    /* robe */
    var spans = {
      13: [6, 9], 14: [5, 10], 15: [4, 11], 16: [3, 12], 17: [3, 12], 18: [3, 12], 19: [3, 12],
      20: [3, 12], 21: [3, 12], 22: [3, 12], 23: [3, 12], 24: [3, 12], 25: [3, 12], 26: [2, 13],
      27: [2, 13], 28: [2, 13], 29: [3, 12]
    };
    for (var y = 13; y <= 29; y++) {
      var s = spans[y];
      q(s[0], y, s[1] - s[0] + 1, 1, OUT);
      if (s[1] - s[0] >= 2) {
        q(s[0] + 1, y, s[1] - s[0] - 1, 1, y >= 28 ? ROBE_D : ROBE);
        if (y >= 14 && y <= 26) {
          q(s[0] + 1, y, 1, 1, ROBE_L);
          if (y >= 16 && y <= 22) q(s[0] + 2, y, 1, 1, ROBE_L);
          q(s[1] - 1, y, 1, 1, ROBE_D);
        }
      }
    }
    /* robe folds */
    q(5, 19, 1, 6, ROBE_D); q(10, 18, 1, 7, ROBE_D); q(8, 23, 1, 3, ROBE_L);
    /* gold + cream hem */
    q(3, 26, 10, 1, '#d9b25c'); q(4, 26, 2, 1, '#ffe08a'); q(9, 26, 2, 1, '#ffe08a');
    q(3, 27, 10, 1, ROBE_D); q(4, 27, 1, 1, '#d9b25c'); q(8, 27, 1, 1, '#d9b25c'); q(11, 27, 1, 1, '#d9b25c');
    /* teal sash */
    q(4, 21, 8, 2, '#2f9a92'); q(4, 21, 3, 1, '#63cfc0'); q(9, 22, 3, 1, '#1f6f70');
    q(9, 23, 2, 2, '#2f9a92'); q(10, 24, 1, 2, '#1f6f70');
    /* shawl */
    var sh = { 11: [5, 10], 12: [3, 12], 13: [3, 12], 14: [3, 12] };
    for (var sy = 11; sy <= 14; sy++) {
      var ss = sh[sy];
      q(ss[0], sy, ss[1] - ss[0] + 1, 1, OUT);
      q(ss[0] + 1, sy, ss[1] - ss[0] - 1, 1, SHAWL);
      q(ss[0] + 1, sy, 1, 1, SHAWL_L);
      q(ss[1] - 1, sy, 1, 1, SHAWL_D);
    }
    q(4, 12, 2, 1, SHAWL_L); q(5, 13, 2, 1, SHAWL_L);
    /* V opening showing robe + gold trim */
    q(6, 14, 4, 1, ROBE_D); q(7, 14, 2, 1, '#2f9a92');
    q(3, 15, 3, 1, OUT); q(4, 15, 2, 1, SHAWL); q(4, 15, 1, 1, SHAWL_L);
    q(10, 15, 3, 1, OUT); q(10, 15, 2, 1, SHAWL_D);
    q(3, 13, 1, 2, OUT); q(12, 12, 1, 3, OUT);
    /* clasp */
    q(7, 12, 2, 2, '#ffd05a'); q(7, 12, 1, 1, '#fff4bf'); q(8, 13, 1, 1, '#c08a32');
    if (lit) q(7, 13, 1, 1, '#9ff4ff');
    /* braid over left shoulder */
    q(4, 11, 2, 1, HAIR); q(4, 12, 1, 1, HAIR_D); q(5, 12, 1, 1, HAIR);
    q(4, 13, 2, 1, HAIR); q(4, 14, 1, 1, HAIR_D); q(5, 14, 1, 1, HAIR);
    q(4, 15, 2, 1, HAIR); q(4, 16, 1, 1, HAIR_D); q(5, 16, 1, 1, HAIR);
    q(4, 17, 2, 1, HAIR_D); q(4, 18, 2, 1, '#ffd05a');
    /* head */
    q(6, 2, 4, 1, HAIR); q(6, 2, 2, 1, '#ffffff'); q(8, 2, 1, 1, HAIR_D);
    q(5, 3, 6, 2, HAIR); q(6, 3, 2, 1, '#ffffff'); q(9, 3, 2, 1, HAIR_D);
    q(10, 3, 2, 1, '#ffd05a'); q(11, 4, 1, 1, '#c08a32');
    q(5, 5, 6, 1, HAIR); q(5, 5, 2, 1, '#ffffff'); q(10, 5, 1, 1, HAIR_D);
    q(4, 6, 2, 2, HAIR); q(10, 6, 2, 2, HAIR);
    q(4, 6, 1, 1, HAIR_D); q(11, 6, 1, 1, HAIR_D); q(4, 7, 1, 1, HAIR_D); q(11, 7, 1, 1, HAIR_D);
    q(6, 6, 4, 1, SKIN); q(6, 6, 2, 1, '#f8d7b0');
    q(5, 7, 6, 1, SKIN); q(5, 7, 1, 1, '#f8d7b0');
    q(5, 8, 6, 1, SKIN);
    q(6, 8, 1, 1, EYE); q(9, 8, 1, 1, EYE);
    q(5, 9, 6, 1, SKIN); q(5, 9, 1, 1, SKIN_D); q(10, 9, 1, 1, SKIN_D);
    q(5, 10, 6, 1, SKIN); q(7, 10, 2, 1, SKIN_D);
    q(4, 8, 1, 2, HAIR); q(11, 8, 1, 2, HAIR); q(4, 9, 1, 1, HAIR_D);
    q(5, 11, 6, 1, SKIN_D); q(5, 11, 2, 1, SKIN); q(9, 11, 1, 1, SKIN);
    q(6, 12, 1, 1, OUT); q(9, 12, 1, 1, OUT);
    /* hand on staff */
    q(10, 17, 2, 2, SKIN); q(10, 18, 2, 1, SKIN_D); q(12, 17, 1, 1, '#f8d7b0');
    /* staff */
    q(12, 5, 2, 24, WOOD_D);
    q(12, 6, 1, 22, WOOD); q(12, 7, 1, 3, WOOD_L); q(12, 14, 1, 2, WOOD_L);
    q(12, 22, 2, 1, '#8f5a32');
    q(11, 28, 3, 2, WOOD_D);
    /* crystal */
    var c1 = lit ? '#ffe884' : '#8ff0ff', c2 = lit ? '#fff8d0' : '#e6ffff', c3 = lit ? '#ffb13b' : '#3fb8d4';
    q(12, 0, 2, 1, c1);
    q(11, 1, 1, 3, c3); q(14, 1, 1, 3, c3);
    q(12, 1, 2, 3, c1); q(12, 2, 2, 1, c2);
    q(12, 4, 2, 1, c3);
  }

  /* ------------------------------------------------------------------ */
  /*  trees, bushes, flowers (pre-rendered)                              */
  /* ------------------------------------------------------------------ */
  var SPR = {}, SPR_LIT = null;

  function makePine(w, h, seed) {
    var c = mkCanvas(w, h), g = c.getContext('2d');
    var cx = Math.floor(w / 2);
    var r = rng(seed);
    /* trunk */
    P(g, cx - 2, h - 12, 4, 12, '#3a231a');
    P(g, cx - 1, h - 12, 2, 12, '#6b4429');
    P(g, cx - 1, h - 11, 1, 9, '#916037');
    P(g, cx - 3, h - 3, 2, 3, '#3a231a'); P(g, cx + 1, h - 3, 2, 3, '#3a231a');
    /* four overlapping boughs */
    var tiers = 4;
    var top = 2 + Math.floor(r() * 2);
    var usable = h - 20;
    for (var i = 0; i < tiers; i++) {
      var ty = top + Math.floor(i * (usable / tiers) * 0.82);
      var th = Math.floor(usable / tiers) + 8;
      var maxHalf = Math.round((w / 2 - 2) * (0.48 + 0.52 * i / (tiers - 1)));
      for (var dy = 0; dy < th; dy++) {
        var t = (dy + 1) / th;
        var half = Math.max(1, Math.round(maxHalf * t));
        var yy = ty + dy;
        if (yy >= h - 10) break;
        P(g, cx - half, yy, half * 2 + 1, 1, '#12513f');
        /* lit left face */
        var litW = Math.max(1, Math.round(half * 0.55));
        P(g, cx - half + 1, yy, litW, 1, '#1f7456');
        if (litW > 2) P(g, cx - half + 1, yy, Math.max(1, Math.floor(litW * 0.45)), 1, '#2f9463');
        if (dy > 1 && dy < th - 2 && r() < 0.42) {
          var hx = cx - half + 2 + Math.floor(r() * Math.max(2, litW - 2));
          P(g, hx, yy, 2, 1, r() < 0.4 ? '#6cc474' : '#3fa66c');
        }
        /* shaded right face */
        var shW = Math.max(1, Math.round(half * 0.5));
        P(g, cx + half - shW + 1, yy, shW, 1, '#0d4239');
        if (half > 4 && (dy === th - 1 || dy === th - 2)) P(g, cx - half, yy, 1, 1, '#0d4239');
      }
      /* jagged bough tips */
      var by = Math.min(h - 11, ty + th - 1);
      if (by > 0 && by < h - 8) {
        P(g, cx - maxHalf, by, 2, 1, '#0d4239');
        P(g, cx + maxHalf - 1, by, 2, 1, '#0d4239');
      }
    }
    /* little crown tip */
    P(g, cx, 0, 1, 3, '#12513f');
    return c;
  }

  function blob(g, cx, cy, rad, cols) {
    for (var y = -rad; y <= rad; y++) {
      var half = Math.floor(Math.sqrt(Math.max(0, rad * rad - y * y)));
      P(g, cx - half, cy + y, half * 2 + 1, 1, cols[0]);
      if (half > 2) {
        P(g, cx - half + 1, cy + y, Math.max(1, Math.floor(half * 0.8)), 1, cols[1]);
        if (y < 0) P(g, cx - half + 2, cy + y, Math.max(1, Math.floor(half * 0.45)), 1, cols[2]);
      }
      if (half > 1) P(g, cx + Math.ceil(half * 0.45), cy + y, Math.max(1, Math.floor(half * 0.55)), 1, cols[3]);
    }
  }

  function makeBroad(w, h, seed) {
    var c = mkCanvas(w, h), g = c.getContext('2d');
    var cx = Math.floor(w / 2);
    var r = rng(seed);
    /* trunk + fork */
    P(g, cx - 2, h - 16, 5, 16, '#3a231a');
    P(g, cx - 1, h - 16, 3, 16, '#6b4429');
    P(g, cx - 1, h - 15, 1, 11, '#916037');
    linePx(g, cx - 1, h - 12, cx - 8, h - 20, '#4a2c1e');
    linePx(g, cx + 1, h - 13, cx + 7, h - 21, '#4a2c1e');
    linePx(g, cx - 1, h - 12, cx - 8, h - 21, '#7a4c2d');
    P(g, cx - 4, h - 3, 3, 3, '#3a231a'); P(g, cx + 2, h - 3, 3, 3, '#3a231a');
    var pal = ['#155a45', '#227a55', '#329466', '#0f463c'];
    /* dark silhouette blobs */
    blob(g, cx, h - 26, 14, pal);
    blob(g, cx - 9, h - 21, 10, pal);
    blob(g, cx + 9, h - 22, 10, pal);
    /* brighter upper-left foliage */
    var hi = ['#227a55', '#329466', '#4cad70', '#1a664a'];
    blob(g, cx - 5, h - 31, 9, hi);
    blob(g, cx + 4, h - 28, 7, ['#1f7150', '#2f8f60', '#57b876', '#175e46']);
    var hi2 = ['#3d9c67', '#58b97a', '#8ada86', '#2c8359'];
    blob(g, cx - 8, h - 34, 5, hi2);
    blob(g, cx + 2, h - 34, 3, hi2);
    /* fruit / pale blossoms */
    for (var i = 0; i < 6; i++) {
      var fx = cx - 12 + Math.floor(r() * 24), fy = h - 38 + Math.floor(r() * 20);
      P(g, fx, fy, 1, 1, r() < 0.5 ? '#ffd86a' : '#ff9eb5');
    }
    return c;
  }

  function makeBush(w, h, seed, flowers) {
    var c = mkCanvas(w, h), g = c.getContext('2d');
    var r = rng(seed), cx = Math.floor(w / 2), base = h - 2;
    var pal = ['#155a45', '#227a55', '#329466', '#0f463c'];
    blob(g, cx, base - 5, 6, pal);
    blob(g, cx - 7, base - 4, 5, pal);
    blob(g, cx + 7, base - 4, 5, pal);
    var hi = ['#2b8a5d', '#46a873', '#7fd486', '#1e6c50'];
    blob(g, cx - 4, base - 7, 5, hi);
    blob(g, cx + 4, base - 6, 4, ['#227a55', '#379564', '#62c17c', '#1a664a']);
    if (flowers) {
      var cols = flowers;
      for (var i = 0; i < 5; i++) {
        var fx = cx - 9 + Math.floor(r() * 18), fy = base - 11 + Math.floor(r() * 8);
        P(g, fx, fy, 1, 1, cols[i % cols.length]);
        if (i % 2 === 0) P(g, fx + 1, fy + 1, 1, 1, '#fff3c4');
      }
    }
    return c;
  }

  function makeFlowerClump(colors) {
    var c = mkCanvas(14, 11), g = c.getContext('2d');
    /* leaves */
    P(g, 2, 7, 3, 3, '#1f6b4a'); P(g, 5, 6, 3, 3, '#2f8a52'); P(g, 8, 7, 4, 3, '#24754e');
    P(g, 4, 5, 2, 2, '#49a95c'); P(g, 9, 5, 2, 2, '#57b96a'); P(g, 6, 8, 2, 2, '#3f9c56');
    P(g, 2, 8, 1, 2, '#57b96a'); P(g, 11, 8, 2, 2, '#1f6b4a'); P(g, 10, 9, 1, 2, '#2f8a52');
    P(g, 1, 9, 12, 1, '#1b5a43');
    var pts = [[2, 3], [6, 1], [10, 3], [4, 5], [8, 5], [12, 6]];
    for (var i = 0; i < pts.length; i++) {
      var col = colors[i % colors.length];
      var x = pts[i][0], y = pts[i][1];
      P(g, x, y, 2, 2, col[0]);
      P(g, x, y, 1, 1, col[1]);
      P(g, x + 1, y + 1, 1, 1, col[2]);
      if (i % 2 === 0) P(g, x, y + 2, 1, 1, '#2f8a52');
    }
    return c;
  }

  var FLOWER_SETS = [
    [['#ff7a9c', '#ffd0dc', '#c9446c'], ['#ffe06a', '#fff7bf', '#d9a43c']],
    [['#ffe06a', '#fff7bf', '#d9a43c'], ['#fff8e8', '#ffffff', '#b9c4d9']],
    [['#b78cff', '#e5d4ff', '#7a55c9'], ['#fff8e8', '#ffffff', '#b9c4d9']],
    [['#f2544e', '#ffa58a', '#ad2d3a'], ['#ffe06a', '#fff7bf', '#d9a43c']],
    [['#7be0e8', '#d9fbff', '#389fbf'], ['#fff8e8', '#ffffff', '#b9c4d9']],
    [['#ff7a9c', '#ffd0dc', '#c9446c'], ['#b78cff', '#e5d4ff', '#7a55c9']]
  ];

  function buildNature() {
    SPR.pineT = [makePine(32, 54, 101), makePine(32, 54, 202), makePine(30, 50, 303)];
    SPR.pineS = [makePine(26, 42, 404), makePine(28, 44, 505)];
    SPR.broad = [makeBroad(38, 44, 606), makeBroad(36, 42, 707)];
    SPR.bush = [
      makeBush(26, 16, 808, null),
      makeBush(26, 16, 909, ['#ff7a9c', '#ffd0dc']),
      makeBush(24, 15, 1010, ['#ffe06a', '#fff8e8']),
      makeBush(26, 16, 1111, ['#b78cff', '#e5d4ff'])
    ];
    SPR.flowers = [];
    for (var i = 0; i < FLOWER_SETS.length; i++) SPR.flowers.push(makeFlowerClump(FLOWER_SETS[i]));
  }

  function buildNatureLit() {
    SPR_LIT = {
      pineT: warmGradeList(SPR.pineT),
      pineS: warmGradeList(SPR.pineS),
      broad: warmGradeList(SPR.broad),
      bush: warmGradeList(SPR.bush),
      flowers: warmGradeList(SPR.flowers)
    };
  }

  /* ------------------------------------------------------------------ */
  /*  Cottages                                                           */
  /* ------------------------------------------------------------------ */
  var HOUSE_L = null, HOUSE_R = null;

  function paintLeftHouse(g, lit) {
    /* canvas 112 x 100, origin world (64, 130) */
    var BEAM = '#6a4029', BEAM_L = '#93603a', BEAM_D = '#44261a';
    var PL = '#ecd9aa', PL_L = '#f9ebc6', PL_D = '#cdb17c';
    var GLASS = lit ? '#ffd35e' : '#1c3863', GLASS_L = lit ? '#fff6c4' : '#5a9cc2', GLASS_D = lit ? '#d99236' : '#122647';
    /* chimney (behind roof) */
    P(g, 77, 2, 12, 24, '#4e5a72');
    P(g, 78, 3, 10, 22, '#8b98ac');
    P(g, 78, 3, 3, 22, '#aab6c7');
    for (var cy = 6; cy < 24; cy += 5) {
      P(g, 78, cy, 10, 1, '#697891');
      P(g, 80 + ((cy / 5) % 2) * 3, cy - 2, 1, 2, '#697891');
    }
    P(g, 75, 1, 16, 3, '#3f4a62'); P(g, 76, 1, 14, 2, '#b4c0cf'); P(g, 75, 4, 16, 1, '#2c3549');
    /* plaster wall */
    P(g, 16, 58, 80, 34, PL);
    P(g, 16, 58, 80, 2, PL_D);
    P(g, 18, 62, 22, 1, PL_L); P(g, 62, 65, 18, 1, PL_L); P(g, 24, 84, 14, 1, PL_L);
    P(g, 72, 86, 14, 1, PL_D); P(g, 86, 72, 6, 1, PL_D); P(g, 38, 89, 16, 1, PL_D);
    for (var i = 0; i < 14; i++) {
      var px = 20 + Math.floor(hash(i, 3, 51) * 72), py = 62 + Math.floor(hash(i, 4, 51) * 26);
      P(g, px, py, 2, 1, i % 2 ? PL_D : PL_L);
    }
    /* timber frame */
    P(g, 16, 58, 4, 34, BEAM); P(g, 16, 58, 1, 34, BEAM_L);
    P(g, 92, 58, 4, 34, BEAM); P(g, 95, 58, 1, 34, BEAM_D);
    P(g, 18, 64, 78, 3, BEAM); P(g, 18, 64, 78, 1, BEAM_L);
    linePx(g, 21, 67, 31, 77, BEAM); linePx(g, 22, 67, 32, 77, BEAM_L);
    linePx(g, 91, 67, 81, 77, BEAM); linePx(g, 90, 67, 80, 77, BEAM_D);
    /* foundation stones */
    P(g, 14, 90, 84, 6, '#3d485c');
    for (var fx = 15; fx < 98; fx += 8) {
      var c = (fx / 8) % 2 === 0 ? '#8e9aa8' : '#7a8799';
      P(g, fx, 91, 7, 4, c); P(g, fx, 91, 7, 1, '#b4bfca');
    }
    /* door (tile 7,13 -> local 48..64, 76..94) */
    P(g, 45, 72, 22, 22, '#3d485c');
    P(g, 49, 72, 14, 2, '#8e9aa8');
    P(g, 46, 74, 20, 2, '#b4bfca'); P(g, 46, 74, 20, 1, '#d5dee5');
    P(g, 45, 76, 3, 18, '#8e9aa8'); P(g, 64, 76, 3, 18, '#566378');
    P(g, 45, 76, 1, 18, '#b4bfca');
    P(g, 48, 76, 16, 18, '#442619');
    P(g, 49, 76, 14, 1, '#b4bfca');
    var doorCols = ['#8a5230', '#7a4628', '#93582f', '#7a4628', '#8a5230', '#7a4628'];
    for (var dx = 0; dx < 6; dx++) {
      P(g, 50 + dx * 2, 78, 2, 16, doorCols[dx]);
      P(g, 50 + dx * 2, 78, 1, 16, dx % 2 === 0 ? '#a5683e' : '#6e3d24');
      P(g, 52 + dx * 2, 78, 1, 16, '#3a2017');
    }
    /* top arch shape */
    P(g, 50, 76, 12, 2, '#6a4029'); P(g, 51, 77, 10, 1, '#4a2c20');
    /* door window + iron bands */
    P(g, 54, 80, 5, 4, GLASS); P(g, 54, 80, 5, 1, GLASS_L);
    P(g, 56, 80, 1, 4, '#442619'); P(g, 54, 82, 5, 1, '#442619');
    P(g, 49, 87, 14, 2, '#2c2a3c'); P(g, 49, 87, 14, 1, '#8b93a8');
    P(g, 51, 87, 1, 1, '#d5dee5'); P(g, 60, 87, 1, 1, '#d5dee5');
    P(g, 49, 91, 14, 1, '#2c2a3c');
    P(g, 61, 89, 2, 2, '#ffd05a'); P(g, 61, 89, 1, 1, '#fff4bf');
    /* step */
    P(g, 43, 94, 26, 4, '#3d485c');
    P(g, 44, 94, 24, 2, '#93a0ae'); P(g, 44, 94, 24, 1, '#c4cfd8'); P(g, 43, 96, 26, 2, '#6a778a');
    /* windows */
    function windowL(x) {
      P(g, x - 2, 67, 22, 20, BEAM);
      P(g, x - 2, 67, 22, 1, BEAM_L); P(g, x - 2, 67, 1, 20, BEAM_L); P(g, x + 19, 67, 1, 20, BEAM_D);
      P(g, x, 69, 18, 16, '#1d2a40');
      P(g, x, 69, 8, 7, GLASS); P(g, x + 10, 69, 8, 7, GLASS);
      P(g, x, 78, 8, 7, GLASS_D); P(g, x + 10, 78, 8, 7, GLASS_D);
      P(g, x, 69, 8, 1, GLASS_L); P(g, x + 10, 69, 8, 1, GLASS_L);
      P(g, x + 1, 70, 2, 3, GLASS_L); P(g, x + 12, 71, 1, 2, GLASS_L);
      /* curtains */
      P(g, x, 69, 2, 15, '#e8d6a8'); P(g, x + 16, 69, 2, 15, '#e8d6a8');
      P(g, x, 69, 1, 15, '#fff0c8'); P(g, x + 17, 69, 1, 15, '#b79766');
      /* mullions */
      P(g, x + 8, 69, 2, 16, BEAM); P(g, x, 76, 18, 2, BEAM);
      P(g, x + 8, 69, 1, 16, BEAM_L);
      /* sill */
      P(g, x - 4, 86, 26, 2, BEAM_L); P(g, x - 4, 88, 26, 2, BEAM); P(g, x - 4, 89, 26, 1, BEAM_D);
      /* flower box */
      P(g, x - 2, 86, 22, 1, '#2f8a52'); P(g, x + 1, 85, 2, 1, '#57b96a'); P(g, x + 8, 85, 3, 1, '#3f9c56'); P(g, x + 16, 85, 2, 1, '#57b96a');
      var cols = ['#ff7a9c', '#ffe06a', '#fff8e8', '#ff8f6e'];
      for (var k = 0; k < 8; k++) {
        var fx = x + k * 2 + 1, fy = 84 + (k % 2);
        P(g, fx, fy, 2, 2, cols[k % cols.length]); P(g, fx, fy, 1, 1, '#fff3d4');
      }
      P(g, x - 1, 90, 20, 1, BEAM_D); P(g, x, 91, 18, 1, '#3a2118');
    }
    windowL(23); windowL(73);
    /* door lantern */
    P(g, 69, 76, 4, 7, '#2c2a3c');
    P(g, 70, 78, 2, 4, lit ? '#ffe06a' : '#28456e');
    if (lit) { P(g, 70, 78, 2, 1, '#fff8d0'); P(g, 69, 76, 4, 1, '#ffd05a'); }
    P(g, 68, 75, 6, 1, '#5a3a2c'); P(g, 69, 83, 4, 1, '#5a3a2c');
    /* roof (over walls) */
    var rTop = 16, rBot = 62;
    for (var y = rTop; y < rBot; y++) {
      var tt = (y - rTop) / (rBot - rTop);
      var sm = tt * tt * (3 - 2 * tt);
      var half = Math.round(12 + sm * 38);
      var xl = 56 - half, xr = 56 + half;
      var band = Math.floor((y - rTop) / 5), by = (y - rTop) % 5;
      var col = '#c44a32';
      if (by === 0) col = '#ea7d46';
      else if (by === 1) col = band % 2 ? '#d85c39' : '#d05436';
      else if (by === 2) col = band % 2 ? '#c44a32' : '#bc4530';
      else if (by === 3) col = '#a5382e';
      else col = '#8b2b2d';
      P(g, xl, y, xr - xl + 1, 1, col);
      if (by >= 1 && by <= 3) {
        var off = (band * 3) % 6;
        for (var sx = xl + ((off - xl) % 6 + 6) % 6; sx < xr; sx += 6) {
          P(g, sx, y, 1, 1, by === 1 ? '#a63a2e' : '#8b2b2d');
        }
      }
      if (by === 1 || by === 2) {
        /* warm highlight dabs on the lit left slope */
        if (xl + 3 + (band % 3) * 4 < 56) P(g, xl + 3 + (band % 3) * 4, y, 2, 1, '#ffa15a');
        if (xr - 6 - (band % 2) * 4 > 56) P(g, xr - 6 - (band % 2) * 4, y, 1, 1, '#e0703f');
      }
      P(g, xl, y, 1, 1, '#5a1d26'); P(g, xr, y, 1, 1, '#5a1d26');
    }
    /* ridge cap */
    P(g, 41, 14, 30, 3, '#5a1d26'); P(g, 42, 14, 28, 1, '#ffb15c'); P(g, 42, 15, 28, 1, '#e87a45'); P(g, 43, 16, 26, 1, '#b5402e');
    /* eave fascia */
    P(g, 5, 61, 102, 4, '#3f1a22');
    P(g, 6, 61, 100, 1, '#8f5c36'); P(g, 6, 62, 100, 1, '#6a4029');
    for (var ex = 8; ex < 104; ex += 7) P(g, ex, 63, 3, 1, '#b07343');
    P(g, 6, 64, 100, 1, '#24141c');
    /* eave corbels */
    P(g, 12, 65, 3, 3, '#44261a'); P(g, 97, 65, 3, 3, '#44261a');
    /* round attic window */
    discPx(g, 56, 36, 9, '#3f1a22');
    discPx(g, 56, 36, 8, '#ffb15c');
    discPx(g, 56, 36, 7, '#8b2b2d');
    discPx(g, 56, 36, 6, '#2a1a26');
    discPx(g, 56, 36, 5, GLASS);
    P(g, 53, 33, 2, 2, GLASS_L); P(g, 52, 35, 1, 2, GLASS_L);
    if (lit) { P(g, 57, 38, 2, 1, '#fff6c4'); }
    P(g, 53, 32, 6, 1, BEAM); P(g, 55, 31, 2, 10, BEAM); P(g, 51, 36, 10, 1, BEAM);
    /* ivy on the left corner */
    var ivy = [[15, 92], [16, 88], [17, 84], [16, 80], [18, 76], [17, 72], [19, 68], [15, 64], [17, 60], [14, 56], [16, 52], [13, 48]];
    for (var v = 0; v < ivy.length; v++) {
      var ix = ivy[v][0], iy = ivy[v][1];
      P(g, ix, iy, 3, 3, v % 2 ? '#2f7a52' : '#1f5c45');
      P(g, ix, iy, 2, 1, '#57ad6c');
      if (v % 3 === 0) P(g, ix + 2, iy + 1, 1, 1, v % 2 ? '#ff7a9c' : '#ffe06a');
    }
    P(g, 20, 66, 1, 18, '#1f5c45'); P(g, 21, 70, 1, 1, '#57ad6c'); P(g, 21, 79, 1, 1, '#57ad6c');
    /* tiny house number plate / wave plank near door */
    P(g, 39, 76, 5, 4, '#c98c55'); P(g, 40, 77, 3, 1, '#ffd05a'); P(g, 39, 79, 5, 1, '#6a4029');
  }

  function paintRightHouse(g, lit) {
    /* canvas 112 x 114, origin world (224, 120) */
    var BEAM = '#5a3a2c', BEAM_L = '#8a5c3c', BEAM_D = '#3a231c';
    var PL = '#f1e2c0', PL_L = '#fcf2d8', PL_D = '#d2ba8e';
    var GLASS = lit ? '#ffd35e' : '#1d3a5f', GLASS_L = lit ? '#fff6c4' : '#5b9bbd', GLASS_D = lit ? '#d99236' : '#132a48';
    var TEAL = '#2f8088', TEAL_L = '#57b5ad', TEAL_M = '#236470', TEAL_D = '#184553', TEAL_K = '#102f3d';
    /* gable plaster triangle (behind roof slopes) */
    for (var y = 12; y <= 68; y++) {
      var half = Math.round((y - 10) * 0.74);
      var xl = 56 - half, xr = 56 + half;
      P(g, xl, y, xr - xl + 1, 1, PL);
      if (y > 20 && y < 64) {
        P(g, xl, y, 3, 1, PL_D);
        P(g, xr - 1, y, 2, 1, PL_D);
      }
    }
    /* shadow under eave / plaster texture */
    P(g, 30, 60, 22, 1, PL_D); P(g, 62, 56, 16, 1, PL_D); P(g, 46, 52, 10, 1, PL_L); P(g, 38, 30, 10, 1, PL_L);
    for (var i = 0; i < 8; i++) {
      var tx = 36 + Math.floor(hash(i, 7, 61) * 40), ty = 26 + Math.floor(hash(i, 8, 61) * 34);
      P(g, tx, ty, 2, 1, i % 2 ? PL_D : PL_L);
    }
    /* gable half-timbering */
    P(g, 55, 14, 2, 54, BEAM); P(g, 55, 14, 1, 54, BEAM_L);
    P(g, 36, 38, 40, 3, BEAM); P(g, 36, 38, 40, 1, BEAM_L);
    linePx(g, 54, 40, 38, 65, BEAM); linePx(g, 55, 40, 39, 65, BEAM_L);
    linePx(g, 58, 40, 74, 65, BEAM); linePx(g, 57, 40, 73, 65, BEAM_D);
    linePx(g, 53, 20, 43, 38, BEAM); linePx(g, 59, 20, 69, 38, BEAM);
    /* round gable window */
    discPx(g, 56, 46, 10, BEAM_D);
    discPx(g, 56, 46, 9, '#8ea0b4');
    discPx(g, 56, 46, 8, BEAM);
    discPx(g, 56, 46, 7, GLASS);
    discPx(g, 56, 46, 5, GLASS_L);
    discPx(g, 56, 46, 4, GLASS);
    P(g, 52, 42, 2, 2, GLASS_L);
    P(g, 56, 39, 1, 15, BEAM); P(g, 49, 46, 15, 1, BEAM);
    discPx(g, 56, 46, 2, GLASS_D);
    if (lit) { discPx(g, 56, 46, 2, '#fff6c4'); }
    /* wall */
    P(g, 16, 66, 80, 38, PL);
    P(g, 16, 66, 80, 2, PL_D);
    P(g, 20, 71, 20, 1, PL_L); P(g, 72, 72, 18, 1, PL_L); P(g, 46, 99, 40, 1, PL_D);
    for (var j = 0; j < 10; j++) {
      var px = 20 + Math.floor(hash(j, 9, 62) * 72), py = 70 + Math.floor(hash(j, 10, 62) * 30);
      P(g, px, py, 2, 1, j % 2 ? PL_D : PL_L);
    }
    /* timber frame */
    P(g, 16, 66, 4, 38, BEAM); P(g, 16, 66, 1, 38, BEAM_L);
    P(g, 92, 66, 4, 38, BEAM); P(g, 95, 66, 1, 38, BEAM_D);
    P(g, 18, 66, 78, 3, BEAM); P(g, 18, 66, 78, 1, BEAM_L);
    P(g, 45, 69, 2, 29, BEAM); P(g, 65, 69, 2, 29, BEAM_L);
    /* foundation */
    P(g, 14, 100, 84, 7, '#3d485c');
    for (var fx = 15; fx < 98; fx += 8) {
      P(g, fx, 101, 7, 5, (fx / 8) % 2 === 0 ? '#8e9aa8' : '#7a8799');
      P(g, fx, 101, 7, 1, '#b4bfca');
    }
    /* shutters + windows */
    function shutter(x, y, w, h) {
      P(g, x, y, w, h, TEAL_D);
      P(g, x + 1, y + 1, w - 2, h - 2, TEAL);
      P(g, x + 1, y + 1, 1, h - 2, TEAL_L);
      for (var sy = y + 2; sy < y + h - 1; sy += 2) P(g, x + 2, sy, w - 3, 1, TEAL_M);
      P(g, x + 1, y + 1, w - 2, 1, TEAL_L);
    }
    function windowR(x) {
      /* x = glass left, 16 wide glass */
      shutter(x - 6, 77, 5, 18);
      shutter(x + 17, 77, 5, 18);
      P(g, x - 1, 77, 18, 18, BEAM);
      P(g, x - 1, 77, 18, 1, BEAM_L);
      P(g, x, 78, 16, 16, '#152840');
      P(g, x, 78, 7, 7, GLASS); P(g, x + 9, 78, 7, 7, GLASS);
      P(g, x, 87, 7, 7, GLASS_D); P(g, x + 9, 87, 7, 7, GLASS_D);
      P(g, x, 78, 7, 1, GLASS_L); P(g, x + 9, 78, 7, 1, GLASS_L);
      P(g, x + 1, 79, 2, 3, GLASS_L); P(g, x + 11, 80, 1, 2, GLASS_L);
      /* curtains */
      P(g, x, 78, 2, 15, '#f1dfb2'); P(g, x + 14, 78, 2, 15, '#f1dfb2');
      P(g, x, 78, 1, 15, '#fff4d2'); P(g, x + 15, 78, 1, 15, '#c9ab7c');
      /* mullions */
      P(g, x + 7, 78, 2, 16, BEAM); P(g, x, 86, 16, 2, BEAM);
      P(g, x + 7, 78, 1, 16, BEAM_L);
      /* sill + flower box */
      P(g, x - 4, 95, 24, 2, BEAM_L); P(g, x - 4, 97, 24, 3, BEAM); P(g, x - 4, 99, 24, 1, BEAM_D);
      P(g, x - 2, 94, 20, 1, '#2f8a52'); P(g, x + 1, 93, 2, 1, '#57b96a'); P(g, x + 8, 93, 3, 1, '#3f9c56'); P(g, x + 15, 93, 2, 1, '#57b96a');
      var cols = lit ? ['#ff8fb0', '#fff3d4', '#c4a6ff', '#ffe06a'] : ['#ff7a9c', '#e5d4ff', '#ffd0dc', '#ffe06a'];
      for (var k = 0; k < 8; k++) {
        var fx = x - 1 + k * 2 + 1, fy = 92 + (k % 2);
        P(g, fx, fy, 2, 2, cols[k % cols.length]); P(g, fx, fy, 1, 1, '#fff3d4');
      }
    }
    windowR(23); windowR(73);
    /* door: tile 17,13 -> local 48..64, 86..104 */
    P(g, 44, 81, 24, 24, '#3d485c');
    P(g, 49, 80, 14, 3, '#8e9aa8'); P(g, 47, 83, 18, 3, '#b4bfca'); P(g, 46, 86, 20, 18, '#6a778a');
    P(g, 45, 83, 2, 21, '#93a0ae'); P(g, 65, 83, 2, 21, '#4c596d');
    P(g, 48, 86, 16, 18, '#152840');
    P(g, 49, 86, 14, 2, TEAL_L); P(g, 50, 88, 12, 16, TEAL);
    var dcol = [TEAL, TEAL_M, '#2a7077', TEAL_M, '#2a7077', TEAL];
    for (var dx = 0; dx < 6; dx++) {
      P(g, 50 + dx * 2, 88, 2, 16, dcol[dx]);
      P(g, 50 + dx * 2, 88, 1, 16, dx % 2 === 0 ? '#47a8a2' : '#1f5b63');
      P(g, 52 + dx * 2, 88, 1, 16, TEAL_D);
    }
    P(g, 50, 86, 12, 2, TEAL_K);
    P(g, 53, 90, 6, 5, '#152840'); P(g, 53, 90, 6, 1, GLASS_L);
    P(g, 55, 90, 1, 5, BEAM); P(g, 57, 90, 1, 5, BEAM); P(g, 53, 92, 6, 1, BEAM);
    P(g, 49, 96, 14, 2, '#25324a'); P(g, 49, 96, 14, 1, '#8b9bb4');
    P(g, 52, 96, 1, 1, '#dbe4ec'); P(g, 60, 96, 1, 1, '#dbe4ec');
    P(g, 49, 101, 14, 1, '#25324a');
    P(g, 60, 98, 2, 2, '#ffd05a'); P(g, 61, 99, 1, 1, '#c08a32'); P(g, 60, 98, 1, 1, '#fff4bf');
    /* door lantern */
    P(g, 40, 81, 5, 9, '#2c2a3c'); P(g, 41, 83, 3, 5, lit ? '#ffe06a' : '#28456e');
    if (lit) { P(g, 41, 83, 3, 1, '#fff8d0'); P(g, 40, 81, 5, 1, '#ffd05a'); }
    P(g, 39, 80, 7, 1, '#5a3a2c'); P(g, 40, 89, 5, 1, '#5a3a2c');
    /* step */
    P(g, 43, 104, 26, 4, '#3d485c');
    P(g, 44, 104, 24, 2, '#93a0ae'); P(g, 44, 104, 24, 1, '#c4cfd8'); P(g, 43, 106, 26, 2, '#6a778a');
    /* roof slopes */
    for (var ry = 10; ry <= 70; ry++) {
      var innerHalf = Math.round((ry - 10) * 0.74);
      var innerL = 56 - innerHalf, innerR = 56 + innerHalf;
      var outerL = innerL - 9, outerR = innerR + 9;
      var band = Math.floor((ry - 10) / 4), by = (ry - 10) % 4;
      var col = by === 0 ? TEAL_L : (by === 3 ? TEAL_D : (band % 2 ? TEAL : TEAL_M));
      /* left slope */
      P(g, outerL, ry, 10, 1, col);
      /* right slope */
      P(g, innerR, ry, 10, 1, col);
      if (by === 1 || by === 2) {
        var off = (band * 3) % 5;
        for (var sx = outerL + ((off - outerL) % 5 + 5) % 5; sx < innerL; sx += 5) P(g, sx, ry, 1, 1, TEAL_K);
        for (var sx2 = innerR + ((off - innerR) % 5 + 5) % 5; sx2 < outerR; sx2 += 5) P(g, sx2, ry, 1, 1, TEAL_K);
      }
      if (by === 0) {
        P(g, outerL + 1, ry, 2, 1, '#9be3d4');
        /* eave highlight on outer edge */
      }
      P(g, outerL, ry, 1, 1, TEAL_K); P(g, outerR, ry, 1, 1, TEAL_K);
      /* inner trim line beside gable */
      P(g, innerL, ry, 1, 1, TEAL_D); P(g, innerR, ry, 1, 1, TEAL_D);
    }
    /* ridge cap along both slopes */
    for (var qy = 10; qy <= 70; qy++) {
      var ih = Math.round((qy - 10) * 0.74);
      var ixL = 56 - ih, ixR = 56 + ih;
      P(g, ixL - 1, qy, 2, 1, TEAL_K); P(g, ixR, qy, 2, 1, TEAL_K);
      if (qy % 5 < 2) { P(g, ixL - 1, qy, 1, 1, '#9be3d4'); P(g, ixR + 1, qy, 1, 1, TEAL); }
    }
    /* eave fascia boards */
    P(g, 2, 68, 14, 4, BEAM); P(g, 3, 68, 12, 1, BEAM_L); P(g, 2, 71, 14, 1, BEAM_D);
    P(g, 96, 68, 14, 4, BEAM); P(g, 97, 68, 12, 1, BEAM_L); P(g, 96, 71, 14, 1, BEAM_D);
    /* apex cap + finial + fish weathervane */
    P(g, 52, 8, 8, 5, TEAL_K); P(g, 53, 8, 6, 2, TEAL_L); P(g, 54, 10, 4, 2, TEAL);
    P(g, 55, 11, 2, 14, '#39485f'); P(g, 55, 11, 1, 14, '#8fa3b8');
    /* fish vane pointing left */
    P(g, 49, 3, 12, 5, '#1b3a4a');
    P(g, 50, 3, 10, 1, '#b6ecdf'); P(g, 51, 4, 9, 2, '#63c2b4'); P(g, 51, 6, 9, 1, '#2f8088');
    P(g, 47, 4, 2, 2, '#63c2b4'); P(g, 45, 4, 2, 1, '#b6ecdf');
    P(g, 61, 1, 5, 2, '#1b3a4a'); P(g, 62, 3, 3, 2, '#1b3a4a'); P(g, 61, 5, 5, 2, '#1b3a4a');
    P(g, 62, 2, 3, 1, '#63c2b4'); P(g, 62, 5, 3, 1, '#2f8088');
    P(g, 52, 4, 1, 1, '#fff8d0');
    P(g, 44, 5, 6, 1, '#39485f'); P(g, 44, 5, 3, 1, '#8fa3b8');
    /* chimney on right slope */
    P(g, 77, 27, 12, 21, '#4e5a72');
    P(g, 78, 28, 10, 19, '#8b98ac'); P(g, 78, 28, 3, 19, '#aab6c7');
    for (var cy2 = 31; cy2 < 46; cy2 += 5) { P(g, 78, cy2, 10, 1, '#697891'); P(g, 80 + ((cy2 / 5) % 2) * 3, cy2 - 2, 1, 2, '#697891'); }
    P(g, 75, 25, 16, 4, '#3f4a62'); P(g, 76, 25, 14, 2, '#b4c0cf'); P(g, 75, 28, 16, 1, '#2c3549');
    /* ivy at right base */
    var ivyR = [[94, 100], [95, 95], [93, 90], [95, 85], [93, 80], [96, 75], [94, 70]];
    for (var vr = 0; vr < ivyR.length; vr++) {
      var vx = ivyR[vr][0], vy = ivyR[vr][1];
      P(g, vx, vy, 3, 3, vr % 2 ? '#2f7a52' : '#1f5c45'); P(g, vx, vy, 2, 1, '#57ad6c');
      if (vr % 2 === 0) P(g, vx + 1, vy + 1, 1, 1, '#ffe06a');
    }
    /* little wave emblem plaque beside door */
    P(g, 32, 86, 7, 5, '#236470'); P(g, 33, 87, 5, 1, '#57b5ad'); P(g, 34, 89, 3, 1, '#ffd05a'); P(g, 32, 91, 7, 1, '#102f3d');
  }

  function buildHouses() {
    HOUSE_L = [mkCanvas(112, 100), mkCanvas(112, 100)];
    HOUSE_R = [mkCanvas(112, 114), mkCanvas(112, 114)];
    for (var lit = 0; lit < 2; lit++) {
      paintLeftHouse(HOUSE_L[lit].getContext('2d'), lit === 1);
      paintRightHouse(HOUSE_R[lit].getContext('2d'), lit === 1);
    }
    HOUSE_L[1] = warmGrade(HOUSE_L[1]);
    HOUSE_R[1] = warmGrade(HOUSE_R[1]);
  }

  /* ------------------------------------------------------------------ */
  /*  The Tower of Tides (north landmark)                                */
  /* ------------------------------------------------------------------ */
  var TOWER = null;

  function stoneColumn(g, x, y, w, h, base, light, dark, mortar, seed) {
    P(g, x, y, w, h, base);
    P(g, x, y, Math.max(2, Math.floor(w * 0.22)), h, light);
    P(g, x + w - Math.max(2, Math.floor(w * 0.28)), y, Math.max(2, Math.floor(w * 0.28)), h, dark);
    for (var yy = y + 5; yy < y + h; yy += 6) {
      P(g, x, yy, w, 1, mortar);
      var off = (Math.floor((yy - y) / 6) % 2) ? 3 : 7;
      for (var xx = x + off; xx < x + w - 2; xx += 9) {
        P(g, xx, yy + 1, 1, 5, mortar);
        if (hash(xx, yy, seed) < 0.45) P(g, xx + 2, yy + 2, 3, 1, light);
        if (hash(xx, yy, seed + 1) < 0.4) P(g, xx + 4, yy + 4, 2, 1, dark);
      }
    }
    P(g, x, y, 1, h, '#131c30'); P(g, x + w - 1, y, 1, h, '#131c30');
  }

  function paintTower(g, lit) {
    /* canvas 160 x 104, origin world (120, 0) */
    var BASE = '#3d4d6c', LIGHT = '#5f7699', HI = '#90a7c5', DARK = '#2a3654', MORTAR = '#1f2b45', OUT = '#111a2e';
    var ROOF_D = '#182a49', ROOF = '#25466d', ROOF_M = '#2c5480', ROOF_L = '#4f84ad', ROOF_K = '#0e182d';
    var GLASS = lit ? '#ffd35e' : '#132743', GLASS_L = lit ? '#fff6c4' : '#2f7090', GLASS_D = lit ? '#d99236' : '#0d1b31';
    /* --- side turrets --- */
    function turret(cx, left) {
      var x = left ? 28 : 114;
      stoneColumn(g, x, 40, 18, 59, BASE, LIGHT, DARK, MORTAR, left ? 3 : 4);
      P(g, x - 2, 37, 22, 5, '#4b5f82'); P(g, x - 2, 37, 22, 1, '#7d95b6'); P(g, x - 2, 41, 22, 1, '#1a243c');
      /* conical roof */
      for (var y = 12; y <= 39; y++) {
        var t = (y - 12) / 27;
        var half = 1 + Math.round(t * 12);
        var col = (y % 4 === 0) ? ROOF_D : ((y % 4 === 1) ? ROOF_M : ROOF);
        P(g, cx - half, y, half * 2 + 1, 1, col);
        P(g, cx - half, y, 1, 1, ROOF_K); P(g, cx + half, y, 1, 1, ROOF_K);
        var litW = Math.max(1, Math.round(half * 0.45));
        P(g, cx - half + 1, y, litW, 1, y % 4 === 0 ? ROOF : ROOF_L);
        var shW = Math.max(1, Math.round(half * 0.4));
        P(g, cx + half - shW, y, shW, 1, ROOF_D);
        if (y === 36 || y === 37) { P(g, cx - half, y, half * 2 + 1, 1, ROOF_L); }
      }
      P(g, cx - 1, 9, 2, 4, '#d9a44a'); P(g, cx - 2, 9, 4, 1, '#ffe08a'); P(g, cx - 1, 12, 2, 1, '#8c6428');
      /* arrow slit */
      P(g, cx - 3, 55, 6, 12, '#18243e'); P(g, cx - 2, 56, 4, 10, GLASS);
      P(g, cx - 2, 56, 2, 4, GLASS_L); P(g, cx - 2, 62, 4, 2, GLASS_D);
      if (lit) { P(g, cx - 1, 58, 2, 3, '#fff6c4'); }
    }
    turret(37, true); turret(123, false);
    /* --- central keep --- */
    stoneColumn(g, 46, 30, 68, 69, BASE, LIGHT, DARK, MORTAR, 9);
    /* big left light face + deep right edge for volume */
    P(g, 46, 34, 5, 64, '#566d91'); P(g, 47, 36, 2, 60, '#7b94b6');
    P(g, 108, 34, 6, 64, '#25314e');
    for (var hy = 40; hy < 98; hy += 6) { P(g, 46, hy, 68, 1, MORTAR); }
    for (var i = 0; i < 26; i++) {
      var hx = 54 + Math.floor(hash(i, 2, 71) * 48), hy2 = 37 + Math.floor(hash(i, 3, 71) * 58);
      P(g, hx, hy2, 3, 1, i % 3 === 0 ? HI : (i % 3 === 1 ? DARK : LIGHT));
      if (i % 4 === 0) P(g, hx, hy2 + 2, 1, 2, MORTAR);
    }
    /* base flare */
    P(g, 40, 92, 80, 8, '#2c3855'); P(g, 40, 92, 80, 1, '#4b5f82');
    for (var bx = 42; bx < 118; bx += 11) { P(g, bx, 94, 9, 5, bx % 22 === 9 ? '#3d4d6c' : '#33415f'); P(g, bx, 94, 9, 1, '#5f7699'); }
    /* parapet */
    P(g, 42, 26, 76, 9, '#33425f'); P(g, 42, 26, 76, 2, '#7289ab'); P(g, 42, 33, 76, 2, '#1b2640');
    for (var cx2 = 46; cx2 < 116; cx2 += 6) P(g, cx2, 34, 3, 2, '#1b2640');
    /* merlons flanking the spire */
    var merlons = [[43, 53], [58, 68], [92, 102], [107, 117]];
    for (var m = 0; m < merlons.length; m++) {
      var mx = merlons[m][0], mw = merlons[m][1] - mx + 1;
      P(g, mx, 18, mw, 9, '#3b4b6a');
      P(g, mx, 18, mw, 2, '#7b94b6'); P(g, mx, 20, 2, 7, '#5f7699'); P(g, mx + mw - 2, 20, 2, 6, '#24304c');
      P(g, mx, 25, mw, 2, '#1b2640'); P(g, mx - 1, 20, 1, 7, OUT);
    }
    /* central spire */
    for (var sy = 9; sy <= 28; sy++) {
      var tt = (sy - 9) / 19;
      var half2 = 1 + Math.round(tt * 16);
      P(g, 80 - half2, sy, half2 * 2 + 1, 1, ROOF);
      P(g, 80 - half2, sy, 1, 1, ROOF_K); P(g, 80 + half2, sy, 1, 1, ROOF_K);
      var lw = Math.max(2, Math.round(half2 * 0.5));
      P(g, 80 - half2 + 1, sy, lw, 1, (sy % 4 === 0) ? ROOF : ROOF_L);
      if (sy % 4 === 1) P(g, 80 - half2 + 2, sy, Math.max(1, lw - 3), 1, '#7fb5d2');
      var sw = Math.max(2, Math.round(half2 * 0.42));
      P(g, 80 + half2 - sw, sy, sw, 1, ROOF_D);
      if (sy % 4 === 3) { P(g, 80 - half2 + 1, sy, half2 * 2 - 1, 1, ROOF_M); }
    }
    P(g, 61, 28, 38, 3, ROOF_K); P(g, 62, 28, 36, 1, '#3f7796'); P(g, 64, 30, 32, 1, '#1f6c7c');
    /* crystal finial */
    if (lit) {
      P(g, 78, 0, 4, 1, '#ffe884'); P(g, 77, 1, 6, 2, '#fff8d0'); P(g, 76, 3, 8, 2, '#ffe066');
      P(g, 77, 5, 6, 2, '#ffb13b'); P(g, 78, 7, 4, 2, '#d98a2a'); P(g, 78, 2, 2, 2, '#ffffff');
    } else {
      P(g, 79, 0, 2, 1, '#1d4f6b'); P(g, 78, 1, 4, 2, '#2a7692'); P(g, 77, 3, 6, 2, '#256b86');
      P(g, 78, 5, 4, 2, '#1b506d'); P(g, 79, 7, 2, 2, '#143b55');
      P(g, 79, 1, 2, 2, '#59b6c9'); P(g, 78, 3, 1, 1, '#3f93ac');
    }
    /* prong brackets holding the crystal */
    P(g, 75, 5, 2, 4, '#263a58'); P(g, 83, 5, 2, 4, '#263a58'); P(g, 76, 8, 8, 2, '#3d5678');
    P(g, 75, 5, 1, 2, '#6a7e9e'); P(g, 76, 9, 8, 1, '#1a2740');
    /* slit windows either side of the rose window */
    function lancet(x) {
      P(g, x - 2, 43, 10, 22, '#1a2540');
      P(g, x - 2, 43, 10, 1, '#748bab'); P(g, x - 2, 43, 1, 22, '#566d91'); P(g, x + 7, 43, 1, 22, '#222e49');
      P(g, x - 1, 45, 8, 18, '#0f1b30');
      P(g, x, 46, 3, 3, '#24304c'); P(g, x + 3, 46, 2, 3, '#24304c');
      P(g, x, 48, 6, 13, GLASS);
      P(g, x, 48, 2, 9, GLASS_L); P(g, x + 4, 51, 2, 8, GLASS_D);
      P(g, x + 2, 49, 2, 12, '#1b2a44');
      if (lit) { P(g, x + 1, 50, 2, 4, '#fff6c4'); P(g, x + 4, 53, 1, 3, '#ffe88c'); }
      P(g, x - 3, 64, 12, 2, '#1f2b45'); P(g, x - 3, 64, 12, 1, '#748bab');
    }
    lancet(56); lancet(98);
    /* rose / tide window */
    discPx(g, 80, 64, 12, '#18243e');
    discPx(g, 80, 64, 11, '#5b7194');
    discPx(g, 80, 64, 10, '#1e2c47');
    discPx(g, 80, 64, 9, lit ? '#ffd766' : '#17364f');
    discPx(g, 80, 64, 7, lit ? '#fff3b5' : '#1d4a64');
    if (lit) {
      P(g, 74, 62, 6, 2, '#7fe9f5'); P(g, 78, 60, 5, 2, '#39b7d6'); P(g, 82, 63, 5, 2, '#7fe9f5');
      P(g, 77, 66, 7, 2, '#39b7d6'); P(g, 80, 62, 3, 4, '#ffffff');
      P(g, 77, 58, 2, 2, '#ffffff');
    } else {
      P(g, 75, 61, 6, 2, '#25607c'); P(g, 79, 59, 5, 2, '#2f7a94'); P(g, 83, 62, 4, 2, '#25607c');
      P(g, 78, 65, 6, 2, '#1e506b'); P(g, 80, 61, 2, 3, '#3d8da6');
      P(g, 76, 59, 2, 2, '#3d8da6');
    }
    P(g, 80, 55, 1, 7, '#1e2c47'); P(g, 80, 66, 1, 7, '#1e2c47'); P(g, 72, 64, 8, 1, '#1e2c47'); P(g, 81, 64, 7, 1, '#1e2c47');
    /* banners flanking the door */
    function banner(x) {
      P(g, x - 2, 47, 12, 2, '#26324a'); P(g, x - 1, 47, 10, 1, '#7b8ea8');
      P(g, x, 49, 8, 30, '#174c5a'); P(g, x + 1, 50, 6, 27, lit ? '#2c8790' : '#1e5f6e');
      P(g, x + 1, 50, 1, 25, lit ? '#63c7bd' : '#2f8f8f');
      P(g, x + 5, 52, 1, 22, '#123f4c');
      P(g, x + 2, 56, 4, 2, '#d9b25c'); P(g, x + 3, 54, 2, 2, '#ffd77a'); P(g, x + 1, 59, 5, 2, '#d9b25c'); P(g, x + 3, 61, 2, 2, '#b78c3e');
      P(g, x, 78, 3, 4, '#174c5a'); P(g, x + 2, 78, 3, 2, '#1e5f6e'); P(g, x + 5, 78, 3, 4, '#123f4c');
      P(g, x, 78, 8, 1, '#0d2a34');
    }
    banner(40); banner(113);
    /* door: tile 12,5 -> local 72..88, 80..96 */
    P(g, 67, 72, 26, 27, '#18243e');
    P(g, 72, 70, 16, 3, '#5b7194'); P(g, 70, 72, 20, 2, '#748bab'); P(g, 68, 74, 24, 2, '#475b7e');
    P(g, 67, 76, 3, 22, '#748bab'); P(g, 90, 76, 3, 22, '#2a3654'); P(g, 67, 76, 1, 22, '#a3b8cf');
    P(g, 70, 76, 20, 2, '#1b2640');
    /* arch stone blocks */
    P(g, 72, 72, 4, 2, '#90a5c2'); P(g, 76, 70, 8, 2, '#a9bcd3'); P(g, 84, 72, 4, 2, '#5b7194');
    /* oaken doors */
    P(g, 72, 78, 16, 19, '#233049');
    P(g, 72, 78, 16, 2, '#18243e');
    P(g, 73, 79, 6, 18, '#4a2e2a'); P(g, 81, 79, 6, 18, '#3f2624');
    P(g, 73, 79, 1, 18, '#7a5140'); P(g, 76, 79, 1, 18, '#35201f'); P(g, 79, 79, 2, 18, '#1a1420');
    P(g, 81, 79, 1, 18, '#6b4235'); P(g, 84, 79, 1, 18, '#35201f'); P(g, 87, 79, 1, 18, '#24161a');
    P(g, 73, 82, 14, 2, '#25324a'); P(g, 73, 82, 14, 1, '#8b9bb4'); P(g, 73, 91, 14, 2, '#25324a'); P(g, 73, 91, 14, 1, '#8b9bb4');
    P(g, 75, 82, 1, 1, '#dbe4ec'); P(g, 84, 82, 1, 1, '#dbe4ec'); P(g, 75, 91, 1, 1, '#dbe4ec'); P(g, 84, 91, 1, 1, '#dbe4ec');
    /* crescent handles */
    P(g, 76, 87, 2, 2, lit ? '#ffe08a' : '#c09a52'); P(g, 82, 87, 2, 2, lit ? '#ffe08a' : '#c09a52');
    P(g, 76, 87, 1, 1, '#fff4bf'); P(g, 82, 87, 1, 1, '#fff4bf');
    /* rune keystone */
    P(g, 78, 73, 4, 5, lit ? '#ffd05a' : '#2b7f97'); P(g, 79, 74, 2, 3, lit ? '#fff6c4' : '#6fd6e6'); P(g, 79, 76, 2, 1, '#143b55');
    /* steps */
    P(g, 64, 96, 32, 3, '#3b4b68'); P(g, 65, 96, 30, 1, '#8da3bf'); P(g, 64, 98, 32, 1, '#162036');
    P(g, 60, 99, 40, 3, '#33415f'); P(g, 61, 99, 38, 1, '#6d84a5'); P(g, 60, 101, 40, 1, '#111a2e');
    /* moss + ivy */
    var moss = [[26, 88], [27, 80], [29, 70], [25, 96], [30, 62], [44, 96], [46, 84], [47, 70], [48, 52], [115, 94], [130, 90], [131, 76], [128, 98], [90, 36], [56, 35], [100, 28], [52, 96], [108, 96]];
    for (var mi = 0; mi < moss.length; mi++) {
      var mx2 = moss[mi][0], my2 = moss[mi][1];
      P(g, mx2, my2, 3, 2, mi % 3 === 0 ? '#2a6b4c' : (mi % 3 === 1 ? '#3f8f5c' : '#22583f'));
      P(g, mx2, my2, 2, 1, '#6fc47a');
      if (mi % 5 === 0) P(g, mx2 + 1, my2 + 2, 1, 2, '#3f8f5c');
      if (mi % 7 === 0) P(g, mx2 + 2, my2 + 1, 1, 1, lit ? '#ffd86a' : '#ff8fb0');
    }
    P(g, 24, 74, 1, 16, '#1f5c45'); P(g, 25, 78, 1, 1, '#57ad6c'); P(g, 25, 86, 1, 1, '#57ad6c');
    P(g, 130, 82, 1, 14, '#1f5c45'); P(g, 129, 86, 1, 1, '#57ad6c'); P(g, 129, 92, 1, 1, '#57ad6c');
  }

  function buildTower() {
    TOWER = [mkCanvas(160, 104), mkCanvas(160, 104)];
    paintTower(TOWER[0].getContext('2d'), false);
    paintTower(TOWER[1].getContext('2d'), true);
    TOWER[1] = warmGrade(TOWER[1]);
  }

  /* ------------------------------------------------------------------ */
  /*  Driftwood town gate (replaces the old north tower shortcut)        */
  /* ------------------------------------------------------------------ */
  var GATE = null;

  function paintGate(g, lit) {
    /* canvas 112 x 100, anchor derived from building door tile:
       origin x = doorTileX - 48, origin y = doorTileY - 80.
       Door tile occupies local x 48..64, y 80..96. */
    var BASE = '#46546e', LIGHT = '#7286a4', HI = '#a8b9ce', DARK = '#2f3b52', MORTAR = '#222d42', OUT = '#131b2d';
    var ROOF_D = '#1d3048', ROOF = '#2a4564', ROOF_L = '#4f7396', ROOF_K = '#101a2b';
    var GLASS = lit ? '#ffe36e' : '#29476a', GLASS_L = lit ? '#fff8d0' : '#5a86a6';
    var WOOD_D = '#3a2118', WOOD = '#6a4029', WOOD_L = '#a2683d';

    function stone(x, y, w, h, seed) {
      P(g, x, y, w, h, BASE);
      for (var yy = y + 5; yy < y + h; yy += 6) {
        P(g, x, yy, w, 1, MORTAR);
        var off = (Math.floor((yy - y) / 6) % 2) ? 4 : 8;
        for (var xx = x + off; xx < x + w - 2; xx += 10) {
          P(g, xx, yy + 1, 1, 5, MORTAR);
          if (hash(xx, yy, seed) < 0.4) P(g, xx + 2, yy + 2, 3, 1, LIGHT);
          if (hash(xx, yy, seed + 1) < 0.35) P(g, xx + 4, yy + 4, 2, 1, DARK);
        }
      }
      P(g, x, y, 3, h, LIGHT);
      P(g, x + w - 4, y, 4, h, DARK);
      P(g, x, y, w, 1, HI);
      P(g, x, y + h - 1, w, 1, OUT);
    }

    /* central curtain wall */
    stone(27, 30, 58, 64, 301);
    /* battlements along central wall */
    for (var mx = 27; mx < 84; mx += 8) {
      P(g, mx, 23, 5, 8, '#3d4c67');
      P(g, mx, 23, 5, 2, HI); P(g, mx, 29, 5, 2, OUT);
      P(g, mx + 4, 25, 1, 4, DARK);
    }
    P(g, 27, 30, 58, 3, '#1b253a');
    P(g, 27, 33, 58, 1, '#607693');

    /* flanking drum towers */
    function tower(x, w, seed) {
      stone(x, 18, w, 76, seed);
      /* crenellations */
      for (var cx = x - 2; cx < x + w + 1; cx += 7) {
        P(g, cx, 12, 4, 7, '#3d4c67');
        P(g, cx, 12, 4, 2, HI);
        P(g, cx, 17, 4, 2, OUT);
      }
      P(g, x - 3, 18, w + 6, 4, '#33415a');
      P(g, x - 3, 18, w + 6, 1, '#8fa3bd');
      P(g, x - 3, 21, w + 6, 1, '#172033');
      /* arrow slits */
      var sx = x + Math.floor(w / 2) - 2;
      P(g, sx, 40, 4, 15, OUT);
      P(g, sx + 1, 42, 2, 11, GLASS);
      P(g, sx + 1, 42, 1, 6, GLASS_L);
      /* little pennant */
      P(g, x + Math.floor(w / 2), 0, 1, 13, '#26324a');
      P(g, x + Math.floor(w / 2), 1, 7, 5, '#2f8088');
      P(g, x + Math.floor(w / 2) + 1, 2, 4, 1, '#9be3d4');
      P(g, x + Math.floor(w / 2) + 6, 4, 2, 2, '#2f8088');
    }
    tower(8, 21, 311);
    tower(83, 21, 317);

    /* base flare + plinth */
    P(g, 4, 92, 104, 6, '#2f3b52');
    P(g, 4, 92, 104, 1, '#8fa3bd');
    P(g, 6, 95, 100, 3, '#222d42');
    for (var bx = 8; bx < 106; bx += 12) {
      P(g, bx, 92, 10, 4, bx % 24 === 8 ? '#52627e' : '#46546e');
      P(g, bx, 92, 10, 1, '#9eb0c8');
    }

    /* central arched passage (door tile local x 48..64, y 80..96) */
    P(g, 38, 55, 36, 39, '#1b253a');
    /* arch stones */
    for (var ay = 0; ay < 12; ay++) {
      var half = Math.round(Math.sqrt(Math.max(0, 144 - (ay - 6) * (ay - 6))) * 1.05);
      var xl = 56 - half, xr = 56 + half;
      var yy = 56 + ay;
      P(g, xl - 3, yy, 4, 1, '#5b6d8a');
      P(g, xl - 3, yy, 4, 1, ay % 3 === 0 ? '#90a4be' : '#5b6d8a');
      P(g, xr - 1, yy, 4, 1, '#3b4962');
      if (ay % 3 === 0) { P(g, xl - 5, yy, 2, 2, '#7286a4'); P(g, xr + 3, yy, 2, 2, '#2f3b52'); }
    }
    /* passage interior with cobbles and warm depth */
    P(g, 41, 67, 30, 28, '#1a2234');
    P(g, 42, 68, 28, 27, '#0e1626');
    P(g, 45, 72, 22, 22, '#17233a');
    P(g, 48, 80, 16, 16, '#26344e');
    for (var py = 82; py < 96; py += 4) {
      var off2 = ((py / 4) % 2) ? 3 : 0;
      for (var px = 48 + off2; px < 64; px += 7) P(g, px, py, 5, 2, (px + py) % 3 === 0 ? '#344563' : '#2d3c57');
    }
    /* raised portcullis teeth */
    P(g, 42, 66, 28, 4, '#2b3750');
    for (var teeth = 43; teeth < 70; teeth += 4) {
      P(g, teeth, 67, 1, 12, '#6f819c');
      P(g, teeth, 78, 1, 3, '#94a8c0');
    }
    P(g, 42, 70, 28, 1, '#4d5e7b');
    /* open wooden gate leaves folded to the sides */
    P(g, 38, 78, 5, 16, WOOD_D); P(g, 39, 79, 3, 14, WOOD); P(g, 40, 79, 1, 13, WOOD_L);
    P(g, 39, 82, 3, 1, '#26324a'); P(g, 39, 89, 3, 1, '#26324a');
    P(g, 69, 78, 5, 16, WOOD_D); P(g, 70, 79, 3, 14, '#5a3522'); P(g, 70, 79, 1, 13, '#8a5a3c');
    P(g, 70, 82, 3, 1, '#26324a'); P(g, 70, 89, 3, 1, '#26324a');

    /* wall lanterns flanking the arch */
    function lantern(lx, ly) {
      P(g, lx, ly, 7, 10, '#26324a');
      P(g, lx + 1, ly + 2, 5, 6, GLASS);
      P(g, lx + 1, ly + 2, 5, 1, GLASS_L);
      P(g, lx, ly, 7, 1, '#8b9bb4');
      P(g, lx + 2, ly - 3, 3, 3, '#3a4962');
      if (lit) { P(g, lx + 2, ly + 3, 3, 4, '#fff8d0'); P(g, lx + 1, ly - 1, 5, 1, '#ffd05a'); }
    }
    lantern(32, 62);
    lantern(73, 62);

    /* banners with wave emblems */
    function banner(x) {
      P(g, x - 1, 36, 10, 2, '#26324a'); P(g, x, 36, 8, 1, '#8b9bb4');
      P(g, x + 1, 38, 6, 22, '#174c5a');
      P(g, x + 2, 39, 4, 20, lit ? '#2c8790' : '#1e5f6e');
      P(g, x + 2, 39, 1, 19, lit ? '#63c7bd' : '#2f8f8f');
      P(g, x + 3, 46, 4, 2, '#d9b25c'); P(g, x + 4, 44, 2, 2, '#ffd77a'); P(g, x + 2, 50, 6, 2, '#d9b25c');
      P(g, x + 1, 60, 2, 3, '#174c5a'); P(g, x + 3, 60, 2, 2, '#1e5f6e'); P(g, x + 5, 60, 2, 3, '#123f4c');
      P(g, x + 1, 60, 6, 1, '#0d2a34');
    }
    banner(34);
    banner(71);

    /* moss, ivy and tiny flowers */
    var moss = [[12, 86], [26, 88], [30, 78], [88, 84], [97, 76], [102, 88], [55, 28], [69, 31], [22, 58], [92, 56]];
    for (var mi = 0; mi < moss.length; mi++) {
      var mx2 = moss[mi][0], my2 = moss[mi][1];
      P(g, mx2, my2, 4, 2, mi % 3 === 0 ? '#2a6b4c' : (mi % 3 === 1 ? '#3f8f5c' : '#22583f'));
      P(g, mx2, my2, 3, 1, '#6fc47a');
      if (mi % 3 === 0) P(g, mx2 + 1, my2 + 2, 1, 3, '#3f8f5c');
      if (mi % 4 === 0) P(g, mx2 + 2, my2 + 2, 1, 1, '#ffe06a');
    }
    P(g, 9, 72, 1, 14, '#1f5c45'); P(g, 10, 76, 1, 1, '#57ad6c');
    P(g, 102, 70, 1, 14, '#1f5c45'); P(g, 101, 75, 1, 1, '#57ad6c');
    /* small welcome sign over the arch */
    P(g, 47, 43, 18, 8, '#3f2518'); P(g, 48, 44, 16, 6, '#d9b77e');
    P(g, 50, 46, 12, 1, '#7a4a2b'); P(g, 51, 48, 9, 1, '#a2683d');
    P(g, 50, 44, 2, 2, '#ffd05a'); P(g, 61, 44, 2, 2, '#ffd05a');
  }

  function buildGate() {
    GATE = [mkCanvas(112, 100), mkCanvas(112, 100)];
    paintGate(GATE[0].getContext('2d'), false);
    paintGate(GATE[1].getContext('2d'), true);
    GATE[1] = warmGrade(GATE[1]);
  }

  /* ------------------------------------------------------------------ */
  /*  Boats, pilings, bollards, props                                    */
  /* ------------------------------------------------------------------ */
  var BOAT = null, SKIFF = null, CRATE = null, BARREL = null;
  var BOAT_LIT = null, SKIFF_LIT = null, CRATE_LIT = null, BARREL_LIT = null;

  function paintBoat(g) {
    /* canvas 72 x 76, origin world (234, 340), local waterline y = 58 */
    var WOODD = '#3f2518', WOOD = '#8a5a36', WOODL = '#c98b55', WOODH = '#e8b77c';
    /* rigging */
    linePx(g, 37, 6, 11, 43, '#3a2a2c'); linePx(g, 37, 6, 63, 43, '#3a2a2c'); linePx(g, 37, 10, 57, 43, '#4d3a36');
    linePx(g, 37, 25, 21, 43, '#4d3a36');
    /* mast */
    P(g, 35, 4, 4, 42, WOODD); P(g, 36, 4, 2, 42, WOOD); P(g, 36, 5, 1, 38, WOODL);
    P(g, 35, 2, 4, 2, '#5a3a24'); P(g, 37, 0, 1, 3, '#a3b5c8');
    /* yard + furled sail */
    P(g, 17, 15, 40, 3, WOODD); P(g, 18, 15, 38, 1, WOODH);
    P(g, 20, 16, 34, 8, '#7a5a3a');
    P(g, 21, 17, 32, 6, '#e7d1a2');
    P(g, 22, 17, 30, 2, '#f7e8c0'); P(g, 22, 22, 30, 1, '#b89766');
    for (var sx = 24; sx < 53; sx += 3) P(g, sx, 23, 3, 1, '#d7bd8c');
    for (var tx = 25; tx < 50; tx += 8) { P(g, tx, 16, 2, 8, '#6b4a30'); P(g, tx, 16, 1, 8, '#9a7048'); }
    /* boom */
    linePx(g, 37, 27, 59, 38, WOODD); linePx(g, 37, 26, 59, 37, WOODL);
    /* bowsprit */
    linePx(g, 11, 44, 1, 39, WOODD); linePx(g, 11, 43, 1, 38, WOODL);
    /* hull */
    P(g, 10, 43, 55, 3, WOODD); P(g, 11, 43, 53, 1, WOODH);
    P(g, 9, 46, 58, 3, '#1e6174'); P(g, 9, 46, 58, 1, '#49b5b0'); P(g, 10, 47, 56, 1, '#2f8f96');
    P(g, 9, 49, 58, 2, '#f1dfb2'); P(g, 10, 49, 56, 1, '#fff3d0'); P(g, 9, 51, 58, 2, '#d8343e'); P(g, 10, 51, 56, 1, '#ff6a55');
    P(g, 10, 53, 54, 3, '#1d5d70'); P(g, 11, 53, 52, 1, '#3a8fa0');
    P(g, 14, 56, 46, 2, '#184c61'); P(g, 15, 56, 44, 1, '#2b768a');
    P(g, 21, 58, 32, 2, '#123a52'); P(g, 22, 58, 30, 1, '#16506b');
    /* planking seams */
    for (var hx = 16; hx < 62; hx += 8) { P(g, hx, 53, 1, 3, '#143f54'); P(g, hx + 3, 56, 1, 2, '#10364a'); }
    /* bow & stern posts */
    P(g, 8, 37, 4, 9, WOODD); P(g, 9, 37, 2, 8, WOOD); P(g, 9, 36, 3, 2, '#ffd05a'); P(g, 9, 36, 2, 1, '#fff4bf');
    P(g, 64, 39, 4, 8, WOODD); P(g, 65, 39, 2, 7, WOOD); P(g, 64, 38, 4, 2, WOODH);
    /* deck furniture */
    P(g, 15, 40, 10, 3, WOODD); P(g, 16, 40, 8, 2, WOODL);
    P(g, 49, 37, 10, 6, WOODD); P(g, 50, 37, 8, 5, '#a26a3e'); P(g, 50, 37, 8, 1, WOODH); P(g, 54, 38, 1, 4, WOODD);
    P(g, 14, 42, 8, 1, WOODH);
    /* rope coil on deck */
    P(g, 18, 41, 6, 2, '#b08d5c'); P(g, 19, 40, 4, 1, '#e9d3a0'); P(g, 23, 42, 2, 1, '#7f5a37');
    /* portholes */
    [[25, 55], [37, 55], [49, 55]].forEach(function (pt) {
      P(g, pt[0], pt[1], 3, 3, '#ffd05a'); P(g, pt[0] + 1, pt[1] + 1, 1, 1, '#122a3e'); P(g, pt[0], pt[1], 1, 1, '#fff4bf');
    });
    /* cleat for mooring rope */
    P(g, 15, 41, 3, 3, '#26324a'); P(g, 15, 41, 3, 1, '#8b9bb4');
  }

  function paintSkiff(g) {
    /* canvas 48 x 34, origin world (84, 384), local waterline y = 28 */
    var WOODD = '#3f2518', WOOD = '#8a5a36', WOODL = '#c98b55', WOODH = '#e8b77c';
    /* oars */
    linePx(g, 16, 10, 35, 22, WOODD); linePx(g, 17, 10, 36, 22, WOODL);
    P(g, 33, 20, 7, 3, WOOD); P(g, 33, 20, 7, 1, WOODH); P(g, 33, 22, 7, 1, WOODD);
    linePx(g, 28, 8, 40, 16, '#6b4429'); P(g, 38, 13, 5, 3, WOODL);
    /* hull */
    P(g, 5, 12, 38, 3, WOODD); P(g, 6, 12, 36, 1, WOODH);
    P(g, 5, 15, 38, 2, '#e9d3a0'); P(g, 6, 15, 36, 1, '#fff0c4');
    P(g, 5, 17, 38, 2, '#2f8f96'); P(g, 6, 17, 36, 1, '#57b5ad');
    P(g, 6, 19, 36, 3, '#1d5d70'); P(g, 7, 19, 34, 1, '#3a8fa0');
    P(g, 9, 22, 30, 3, '#184c61'); P(g, 10, 22, 28, 1, '#2b768a');
    P(g, 14, 25, 20, 2, '#123a52');
    P(g, 6, 11, 3, 8, WOODD); P(g, 7, 11, 1, 7, WOOD); P(g, 39, 12, 3, 7, WOODD); P(g, 40, 12, 1, 6, WOOD);
    /* interior + seats */
    P(g, 9, 10, 30, 3, '#3a231a'); P(g, 10, 10, 28, 2, '#7a4a2b'); P(g, 18, 10, 3, 3, WOODH); P(g, 30, 10, 3, 3, WOODH);
    P(g, 12, 13, 24, 1, '#c98b55'); P(g, 20, 14, 8, 1, '#5a3520');
    /* tiny rope coil */
    P(g, 12, 11, 4, 2, '#e9d3a0'); P(g, 13, 11, 2, 1, '#fff0c4'); P(g, 16, 13, 1, 1, '#7f5a37');
  }

  function paintCrate(g, w, h) {
    var D = '#4a2c1a', M = '#a26a3e', L = '#d99c5c', H = '#f3c986';
    P(g, 0, 0, w, h, D);
    P(g, 1, 1, w - 2, h - 2, M);
    P(g, 1, 1, w - 2, 1, H); P(g, 1, 1, 1, h - 2, L);
    P(g, 2, 3, w - 4, 1, D); P(g, 2, h - 5, w - 4, 1, D);
    linePx(g, 3, h - 4, w - 4, 3, L); linePx(g, 3, h - 3, w - 4, 4, D);
    P(g, 1, 1, 2, 2, '#ffd05a'); P(g, w - 3, 1, 2, 2, '#ffd05a'); P(g, 1, h - 3, 2, 2, '#ffd05a'); P(g, w - 3, h - 3, 2, 2, '#ffd05a');
    P(g, 1, h - 1, w - 2, 1, '#2a1710');
  }
  function paintBarrel(g, w, h) {
    var D = '#3f2518', M = '#8a5a36', L = '#c98b55', H = '#e8b77c';
    P(g, 1, 0, w - 2, h, D);
    P(g, 2, 0, w - 4, h - 1, M);
    P(g, 2, 1, 2, h - 2, L); P(g, 2, 1, 1, h - 3, H); P(g, w - 3, 1, 1, h - 2, D);
    P(g, 1, 2, w - 2, 2, '#b9c3d0'); P(g, 2, 2, 1, 2, '#eef4f7'); P(g, 1, h - 4, w - 2, 2, '#7a8799'); P(g, 2, h - 4, 1, 2, '#b9c3d0');
    P(g, 3, 1, w - 6, 1, H); P(g, 3, 0, w - 6, 1, '#2a1710');
    P(g, 3, h - 1, w - 6, 1, '#2a1710');
  }

  function buildProps() {
    BOAT = mkCanvas(72, 76); paintBoat(BOAT.getContext('2d'));
    SKIFF = mkCanvas(48, 34); paintSkiff(SKIFF.getContext('2d'));
    CRATE = mkCanvas(14, 14); paintCrate(CRATE.getContext('2d'), 14, 14);
    BARREL = mkCanvas(12, 14); paintBarrel(BARREL.getContext('2d'), 12, 14);
    BOAT_LIT = warmGrade(BOAT); SKIFF_LIT = warmGrade(SKIFF);
    CRATE_LIT = warmGrade(CRATE); BARREL_LIT = warmGrade(BARREL);
  }

  /* ------------------------------------------------------------------ */
  /*  per-frame prop painters                                            */
  /* ------------------------------------------------------------------ */
  function drawSmoke(g, x, y, t) {
    for (var i = 0; i < 3; i++) {
      var ph = (t * 0.34 + i / 3) % 1;
      var px = Math.round(x + Math.sin(ph * 5 + i * 2) * 2 + ph * 5);
      var py = Math.round(y - ph * 15);
      var size = ph < 0.35 ? 3 : (ph < 0.7 ? 2 : 1);
      if (ph < 0.8) {
        P(g, px, py, size + 1, size, ph < 0.5 ? '#dfe6f0' : '#aab8cc');
        if (ph < 0.35) P(g, px, py, size, 1, '#ffffff');
      }
    }
  }

  function drawBoat(g, t, lit, cx, wl) {
    /* anchored at waterline (cx, wl); sprite extends upward */
    cx = Math.round(cx); wl = Math.round(wl);
    var bob = Math.round(Math.sin(t * 1.7) * 1.0);
    /* reflection */
    for (var i = 0; i < 6; i++) {
      var yy = wl + 2 + i * 3;
      var ph = Math.floor((t * 2 + i * 0.7) * 2) % 4;
      var x0 = cx - 22 + i * 2 + ph, w = 42 - i * 5;
      if (lit) {
        P(g, x0, yy, w, 1, i % 2 === 0 ? '#1f6f80' : '#248892');
        P(g, x0 + 4, yy + 1, Math.max(4, w - 10), 1, i % 2 === 0 ? '#185a6e' : '#1b6b7c');
      } else {
        P(g, x0, yy, w, 1, i % 2 === 0 ? '#164a66' : '#1a5878');
        P(g, x0 + 4, yy + 1, Math.max(4, w - 10), 1, i % 2 === 0 ? '#113b56' : '#154d6c');
      }
    }
    /* red hull reflection flecks */
    P(g, cx - 16 + (Math.floor(t * 3) % 5), wl + 4, 5, 1, lit ? '#a6333a' : '#7c2334'); P(g, cx + 6 + (Math.floor(t * 2.3) % 7), wl + 8, 7, 1, lit ? '#8f2b34' : '#6c1e30');
    g.drawImage(lit ? BOAT_LIT : BOAT, cx - 36, wl - 58 + bob);
    /* pennant on the mast */
    var tipX = cx + 2, tipY = wl - 54 + bob;
    var flutter = Math.round(Math.sin(t * 6.5) * 1.2);
    P(g, tipX, tipY, 7, 3, '#d8343e');
    P(g, tipX, tipY, 5, 1, '#ff6a55'); P(g, tipX + 7, tipY + flutter, 3, 2, '#ffd05a'); P(g, tipX + 10, tipY + flutter, 2, 1, '#ffe884');
    P(g, tipX + 1, tipY + 3, 4, 1, '#9c2038');
    /* waterline foam + ripple rings around hull */
    for (var fx = cx - 26; fx < cx + 28; fx += 4) {
      var ff = Math.floor((fx + 300 + t * 9) / 4) % 3;
      if (ff !== 1) P(g, fx, wl + bob + (ff === 0 ? 0 : 1), 3, 1, COL.foam);
      if (ff === 0) P(g, fx + 1, wl + 2 + bob, 2, 1, COL.shallow);
    }
    P(g, cx - 26, wl + 2 + bob, 5, 1, COL.white); P(g, cx + 22, wl + 2 + bob, 6, 1, COL.white);
    P(g, cx + 32, wl + 5, 5, 1, COL.foam); P(g, cx - 32, wl + 7, 4, 1, COL.foam);
    if (lit) {
      P(g, cx - 20 + Math.floor((t * 5) % 6), wl + 1 + bob, 3, 1, '#fff3b5');
      P(g, cx + 10 + Math.floor((t * 4) % 8), wl + 1 + bob, 2, 1, '#ffe884');
      P(g, cx - 4, wl + 5, 2, 1, '#ffd05a');
      P(g, cx - 14 + Math.floor((t * 3) % 9), wl + 8, 4, 1, '#ffd05a');
      P(g, cx + 16, wl + 11, 3, 1, '#ffe884');
    }
  }

  function drawSkiff(g, t, lit, cx, wl) {
    cx = Math.round(cx); wl = Math.round(wl);
    var bob = Math.round(Math.sin(t * 2.1 + 1.2) * 0.9);
    for (var i = 0; i < 4; i++) {
      var yy = wl + 2 + i * 2;
      if (lit) P(g, cx - 17 + i * 2 + (Math.floor(t * 2 + i) % 3), yy, 30 - i * 5, 1, i % 2 === 0 ? '#1f6f80' : '#248892');
      else P(g, cx - 17 + i * 2 + (Math.floor(t * 2 + i) % 3), yy, 30 - i * 5, 1, i % 2 === 0 ? '#164a66' : '#1b5b7b');
    }
    g.drawImage(lit ? SKIFF_LIT : SKIFF, cx - 24, wl - 28 + bob);
    for (var fx = cx - 20; fx <= cx + 18; fx += 4) {
      var ff = Math.floor((fx + 200 + t * 7) / 4) % 3;
      if (ff !== 1) P(g, fx, wl + bob, 3, 1, COL.foam);
      if (ff === 0) P(g, fx + 1, wl + 2 + bob, 2, 1, COL.shallow);
    }
    P(g, cx - 22, wl + 2 + bob, 4, 1, COL.white); P(g, cx + 16, wl + 3, 4, 1, COL.foam);
    if (lit) {
      P(g, cx - 10 + Math.floor((t * 4) % 6), wl + 1 + bob, 2, 1, '#ffe884');
      P(g, cx + Math.floor((t * 3) % 8), wl + 4, 3, 1, '#ffd05a');
    }
  }

  function drawPiling(g, x, yWater, h, t, lit) {
    /* post standing in the water, top h px above the waterline */
    var top = yWater - h;
    var reflA = lit ? '#1c6a7c' : '#164a66', reflB = lit ? '#165668' : '#123b56';
    var pOut = lit ? '#3f2516' : '#2e1b14', pBase = lit ? '#a26634' : '#8a5a36';
    var pL = lit ? '#e6994f' : '#c98b55', pHi = lit ? '#ffc671' : '#e8b77c';
    var pD = lit ? '#804e29' : '#6a4329', pCap = lit ? '#fff2c2' : '#fff0c4', pK = lit ? '#4c2b1a' : '#3a2118';
    /* reflection */
    P(g, x - 2, yWater + 2, 5, 5, reflA); P(g, x - 1, yWater + 5, 3, 4, reflB);
    /* post */
    P(g, x - 3, top, 7, h + 6, pOut);
    P(g, x - 2, top + 1, 5, h + 4, pBase);
    P(g, x - 2, top + 1, 2, h + 4, pL);
    P(g, x - 2, top + 2, 1, h - 2, pHi);
    P(g, x + 1, top + 2, 2, h + 3, pD);
    /* cap */
    P(g, x - 3, top, 7, 2, pHi); P(g, x - 2, top, 5, 1, pCap); P(g, x - 3, top + 2, 7, 1, pK);
    /* wood bands + rope wraps */
    P(g, x - 2, top + 7, 5, 1, pD);
    P(g, x - 3, top + Math.round(h * 0.45), 7, 2, lit ? '#f2cf8e' : '#d7b77f'); P(g, x - 3, top + Math.round(h * 0.45), 7, 1, lit ? '#fff2c2' : '#f7e4b6');
    P(g, x - 3, top + Math.round(h * 0.45) + 2, 7, 1, lit ? '#a37444' : '#8a6a40');
    /* barnacles */
    P(g, x - 1, top + h - 5, 1, 1, '#d5dee5'); P(g, x + 1, top + h - 8, 1, 1, '#aab8c8');
    /* waterline foam */
    var ph = Math.floor((t * 3.5 + x * 0.13) * 2) % 3;
    P(g, x - 5, yWater, 3, 1, lit ? '#fff6cf' : COL.foam); P(g, x + 3, yWater + 1, 4, 1, lit ? '#fff6cf' : COL.foam);
    P(g, x - 4, yWater + 2, 2, 1, lit ? '#66d6dc' : COL.shallow); P(g, x + 2, yWater + 2, 3, 1, lit ? '#66d6dc' : COL.shallow);
    if (ph === 0) { P(g, x - 6, yWater - 1, 2, 1, lit ? '#fffbe0' : COL.white); P(g, x + 5, yWater, 2, 1, lit ? '#fffbe0' : COL.white); }
    if (ph === 1) P(g, x - 5, yWater + 1, 2, 1, lit ? '#fffbe0' : COL.white);
    if (lit) {
      P(g, x - 1 + (ph), yWater - 1, 2, 1, '#ffe884');
      if (ph === 0) P(g, x - 2, top + 2, 1, 2, '#fff8d0');
    }
  }

  function drawBollard(g, x, y, t, lit) {
    /* short post with rope coil, feet at y */
    var bOut = lit ? '#3f2516' : '#2e1b14', bBase = lit ? '#a26634' : '#8a5a36';
    var bL = lit ? '#e6994f' : '#c98b55', bHi = lit ? '#ffc671' : '#e8b77c';
    var bD = lit ? '#804e29' : '#6a4329', bCap = lit ? '#fff2c2' : '#fff0c4', bK = lit ? '#4c2b1a' : '#3a2118';
    var rc = lit ? '#ffe2a0' : '#e9d3a0', rl = lit ? '#fff6d2' : '#fff0c4', rd = lit ? '#966635' : '#7f5a37';
    P(g, x - 4, y - 1, 9, 2, bK);
    P(g, x - 3, y - 9, 7, 9, bOut);
    P(g, x - 2, y - 8, 5, 8, bBase);
    P(g, x - 2, y - 8, 2, 8, bL); P(g, x - 2, y - 7, 1, 6, bHi);
    P(g, x + 1, y - 6, 2, 5, bD);
    P(g, x - 4, y - 10, 9, 2, bHi); P(g, x - 3, y - 10, 7, 1, bCap); P(g, x - 4, y - 8, 9, 1, bK);
    /* rope wraps */
    P(g, x - 3, y - 6, 7, 2, rc); P(g, x - 3, y - 6, 7, 1, rl); P(g, x - 3, y - 4, 7, 1, rd);
    P(g, x - 2, y - 5, 1, 1, lit ? '#d1a35c' : '#b99464'); P(g, x + 2, y - 5, 1, 1, lit ? '#d1a35c' : '#b99464');
    if (lit) {
      P(g, x - 1, y - 11, 2, 1, '#ffe884');
      if ((Math.floor(t * 2 + x * 0.2) % 4) === 0) P(g, x + 3, y - 8, 1, 1, '#fff8d0');
    }
  }

  function drawRope(g, x0, y0, x1, y1, sag, lit) {
    var dx = x1 - x0, dy = y1 - y0;
    var n = Math.max(Math.abs(dx), Math.abs(dy), 1);
    var rc = lit ? '#ffe2a0' : COL.rope, rl = lit ? '#fff6d2' : COL.ropeL, rd = lit ? '#966635' : COL.ropeD;
    for (var i = 0; i <= n; i++) {
      var u = i / n;
      var x = Math.round(x0 + dx * u);
      var y = Math.round(y0 + dy * u + sag * 4 * u * (1 - u));
      P(g, x, y, 1, 1, rc);
      if (i % 3 === 0) P(g, x, y, 1, 1, rl);
      if (i % 4 === 2) P(g, x, y + 1, 1, 1, rd);
    }
  }

  function drawBuoy(g, x, y, t, phase, body, lit) {
    var bob = Math.round(Math.sin(t * 1.9 + phase) * 1.2);
    var yy = y + bob;
    P(g, x - 3, yy + 3, 6, 5, '#40151f'); P(g, x - 2, yy + 1, 5, 8, body);
    P(g, x - 2, yy + 1, 2, 5, '#ff7a6e'); P(g, x - 2, yy + 4, 5, 2, '#fff3d0'); P(g, x + 1, yy + 2, 2, 6, '#7a1f2b');
    P(g, x - 1, yy - 1, 2, 2, '#26324a');
    /* reflection + foam ring */
    P(g, x - 2, yy + 9, 5, 3, lit ? '#7a2a33' : '#5a1d2a'); P(g, x - 3, yy + 11, 6, 2, lit ? '#4e1e29' : '#3a1622');
    P(g, x - 5, yy + 7, 2, 1, lit ? '#fff6cf' : COL.foam); P(g, x + 4, yy + 7, 2, 1, lit ? '#fff6cf' : COL.foam);
    P(g, x - 4, yy + 8, 2, 1, lit ? '#66d6dc' : COL.shallow); P(g, x + 3, yy + 8, 2, 1, lit ? '#66d6dc' : COL.shallow);
    if (Math.floor((t * 2.4 + phase) * 2) % 3 === 0) { P(g, x - 5, yy + 6, 2, 1, lit ? '#fffbe0' : COL.white); P(g, x + 3, yy + 6, 2, 1, lit ? '#fffbe0' : COL.white); }
    if (lit && Math.floor((t * 3 + phase) * 2) % 4 === 0) P(g, x + 2, yy + 11, 2, 1, '#ffe884');
  }

  function drawRock(g, x, y, w, h, seed, t, lit) {
    /* x,y = center & waterline */
    var i;
    var rA = lit ? '#1a6d7c' : '#123e59', rB = lit ? '#248b92' : '#175270', rC = lit ? '#145a6a' : '#103652';
    var sA = lit ? '#5c5348' : '#2a3549', sB = lit ? '#8a7a66' : '#48566c';
    var sC = lit ? '#b8a487' : '#6f8094', sD = lit ? '#3e3830' : '#1d2638';
    var foamC = lit ? '#fff6cf' : COL.foam;
    P(g, x - w / 2 + 2, y + 2, w - 4, 3, rA);
    for (i = 0; i < 6; i++) {
      var lx = x - w / 2 + 3 + Math.floor(hash(i, 2, seed) * (w - 8));
      P(g, lx + (Math.floor(t * 2 + i) % 3), y + 3 + (i % 3) * 2, 4, 1, i % 2 ? rB : rC);
    }
    for (var row = 0; row < h; row++) {
      var tt = row / h;
      var half = Math.max(2, Math.round((w / 2) * (0.55 + 0.45 * tt)));
      var yy = y - h + row;
      P(g, x - half, yy, half * 2, 1, sA);
      P(g, x - half, yy, Math.max(2, Math.round(half * 0.7)), 1, sB);
      P(g, x - half + 1, yy, Math.max(1, Math.round(half * 0.35)), 1, sC);
      P(g, x + Math.round(half * 0.4), yy, Math.max(1, Math.round(half * 0.5)), 1, sD);
    }
    /* moss cap + foam */
    P(g, x - 4, y - h, 5, 2, lit ? '#58a85f' : '#3f8f5c'); P(g, x - 3, y - h, 3, 1, lit ? '#a4e27f' : '#7fd486');
    P(g, x + 2, y - h + 1, 4, 1, lit ? '#463f36' : '#27344a');
    for (i = 0; i < w; i += 4) {
      var ff = Math.floor((i + t * 8) / 4) % 3;
      if (ff !== 1) P(g, x - w / 2 + i, y + (ff === 0 ? 0 : 1), 3, 1, foamC);
      if (ff === 0) P(g, x - w / 2 + i + 1, y - 1, 2, 1, lit ? '#fffbe0' : COL.white);
    }
    if (lit) {
      P(g, x - 2 + (Math.floor(t * 3) % 5), y, 2, 1, '#ffe884');
      if ((Math.floor(t * 2) % 3) === 0) P(g, x + 3, y - h + 2, 1, 1, '#fff3b5');
    }
  }

  function drawGull(g, x, y, facingLeft, t) {
    /* tiny perched gull, feet at (x,y) */
    var bob = Math.round(Math.sin(t * 2.2 + x) * 0.6);
    var dir = facingLeft ? -1 : 1;
    y += bob;
    P(g, x - 1, y - 2, 1, 2, '#d98a2a'); P(g, x + 1, y - 2, 1, 2, '#d98a2a');
    P(g, x - 3, y - 7, 7, 5, '#26324a'); P(g, x - 2, y - 8, 5, 6, '#f4f7fa');
    P(g, x - 2, y - 5, 5, 3, '#c3d0dc'); P(g, x - 1, y - 4, 3, 2, '#8fa3b8');
    P(g, x - 2, y - 10, 4, 3, '#f4f7fa'); P(g, x - 3, y - 11, 5, 1, '#26324a');
    P(g, x + dir * 2, y - 9, 2, 1, '#ffb13b'); P(g, x + dir * 4, y - 9, 1, 1, '#d9802a');
    P(g, x + dir * 1, y - 10, 1, 1, '#20233a');
    P(g, x - 3, y - 4, 2, 2, '#aab8c8'); P(g, x + 2, y - 5, 2, 2, '#dbe4ec');
  }

  function drawWell(g, cx, baseY, t, lit) {
    /* stone well with shingled hood */
    var x = cx, y = baseY;
    P(g, x - 13, y - 2, 26, 3, '#1e2738');
    /* stone ring */
    P(g, x - 11, y - 16, 22, 14, '#39465c');
    P(g, x - 10, y - 15, 20, 12, '#8e9aa8');
    for (var i = 0; i < 4; i++) {
      P(g, x - 10 + i * 5, y - 15, 5, 5, i % 2 ? '#9eabba' : '#7f8d9f');
      P(g, x - 10 + i * 5, y - 15, 5, 1, '#c9d4dc');
      P(g, x - 10 + i * 5, y - 10, 5, 4, i % 2 ? '#6e7b8f' : '#7d8b9d');
      P(g, x - 10 + i * 5, y - 10, 5, 1, '#aab7c4');
    }
    P(g, x - 11, y - 16, 22, 2, '#c9d4dc'); P(g, x - 11, y - 15, 22, 1, '#dbe4ec');
    /* dark mouth */
    P(g, x - 8, y - 19, 16, 4, '#1e2738'); P(g, x - 7, y - 20, 14, 2, '#39465c'); P(g, x - 6, y - 20, 12, 2, '#101a2c');
    P(g, x - 4, y - 20, 3, 1, lit ? '#ffe884' : '#2f6f8c'); P(g, x + 1, y - 19, 2, 1, lit ? '#ffd05a' : '#245a75');
    /* posts */
    P(g, x - 10, y - 36, 3, 18, '#3f2518'); P(g, x - 9, y - 35, 1, 17, '#b5794a');
    P(g, x + 7, y - 36, 3, 18, '#3f2518'); P(g, x + 7, y - 35, 1, 17, '#8a5a36');
    /* crossbar + rope + bucket */
    P(g, x - 8, y - 28, 16, 2, '#3f2518'); P(g, x - 8, y - 28, 16, 1, '#c98b55');
    P(g, x - 1, y - 26, 2, 6, '#e9d3a0'); P(g, x - 1, y - 25, 1, 4, '#b99464');
    P(g, x - 3, y - 21, 6, 5, '#3f2518'); P(g, x - 2, y - 20, 4, 3, '#c98b55'); P(g, x - 2, y - 20, 4, 1, '#e8b77c');
    /* shingled hood */
    for (var ry = 0; ry < 10; ry++) {
      var half = 4 + ry * 1.5;
      var yy = y - 46 + ry;
      P(g, x - half, yy, half * 2, 1, ry % 3 === 0 ? '#3f8f9a' : (ry % 3 === 1 ? '#2c7480' : '#23606b'));
      P(g, x - half, yy, 1, 1, '#163a45'); P(g, x + half - 1, yy, 1, 1, '#163a45');
      if (ry % 3 === 1) for (var sx = x - half + 3; sx < x + half - 1; sx += 5) P(g, sx, yy, 1, 1, '#163a45');
      if (ry % 3 === 0) P(g, x - half + 1, yy, Math.max(1, Math.round(half * 0.6)), 1, '#63b8b4');
    }
    P(g, x - 4, y - 48, 8, 2, '#183f4a'); P(g, x - 3, y - 48, 6, 1, '#8fd6cc');
    /* little finial */
    P(g, x - 1, y - 51, 2, 3, '#ffd05a'); P(g, x - 1, y - 51, 1, 1, '#fff4bf');
    /* flowers + moss at base */
    P(g, x - 14, y, 4, 1, '#1b5a43'); P(g, x + 10, y, 4, 1, '#1b5a43');
    P(g, x - 13, y - 2, 3, 3, '#2f8a52'); P(g, x - 13, y - 3, 1, 1, '#ff7a9c'); P(g, x - 11, y - 2, 1, 1, '#ffd0dc');
    P(g, x + 10, y - 2, 3, 3, '#2f8a52'); P(g, x + 11, y - 3, 1, 1, '#ffe06a'); P(g, x + 12, y - 1, 1, 1, '#fff7bf');
    if (lit) { P(g, x - 5, y - 20, 2, 1, '#fff3b5'); }
  }

  function drawNotice(g, cx, baseY, t, lit) {
    var x = cx, y = baseY;
    /* posts */
    P(g, x - 8, y - 24, 3, 26, '#3f2518'); P(g, x - 7, y - 23, 1, 24, '#b5794a');
    P(g, x + 5, y - 24, 3, 26, '#3f2518'); P(g, x + 5, y - 23, 1, 24, '#8a5a36');
    /* board */
    P(g, x - 12, y - 32, 24, 18, '#3f2518');
    P(g, x - 11, y - 31, 22, 16, '#c98b55'); P(g, x - 11, y - 31, 22, 1, '#e8b77c'); P(g, x - 11, y - 31, 1, 16, '#e8b77c'); P(g, x + 10, y - 31, 1, 16, '#8a5a36');
    for (var gy = y - 28; gy < y - 17; gy += 4) P(g, x - 9, gy, 18, 1, '#a2683d');
    /* pinned notices (abstract scribbles, no text) */
    P(g, x - 8, y - 29, 7, 8, '#f4ead0'); P(g, x - 7, y - 27, 5, 1, '#8c7a5c'); P(g, x - 7, y - 25, 4, 1, '#a89572'); P(g, x - 7, y - 23, 5, 1, '#a89572'); P(g, x - 6, y - 30, 2, 1, '#d8343e');
    P(g, x + 1, y - 28, 8, 6, '#e9e2c6'); P(g, x + 2, y - 26, 6, 1, '#8c7a5c'); P(g, x + 2, y - 24, 4, 1, '#a89572'); P(g, x + 4, y - 29, 2, 1, '#2f8088');
    P(g, x, y - 21, 7, 5, '#f7d8a2'); P(g, x + 1, y - 20, 5, 1, '#9b6a45'); P(g, x + 1, y - 18, 4, 1, '#9b6a45'); P(g, x + 2, y - 22, 2, 1, '#d8343e');
    /* little roof */
    for (var ry = 0; ry < 6; ry++) {
      var half = 13 - ry * 0.6;
      P(g, x - half, y - 39 + ry, half * 2, 1, ry % 2 ? '#8f3a30' : '#c44a32');
      P(g, x - half, y - 39 + ry, Math.round(half), 1, ry % 2 ? '#c44a32' : '#ea7d46');
    }
    P(g, x - 13, y - 39, 26, 1, '#ffb15c'); P(g, x - 14, y - 34, 28, 1, '#5a1d26');
    /* hanging lantern */
    P(g, x + 11, y - 30, 4, 2, '#26324a'); P(g, x + 12, y - 28, 3, 5, lit ? '#ffe06a' : '#28456e');
    if (lit) { P(g, x + 12, y - 28, 1, 4, '#fff8d0'); P(g, x + 11, y - 31, 5, 1, '#ffd05a'); }
    /* tufts + flowers */
    P(g, x - 13, y - 2, 6, 3, '#2f8a52'); P(g, x + 8, y - 2, 6, 3, '#1f6b4a');
    P(g, x - 12, y - 3, 1, 1, '#ffe06a'); P(g, x + 10, y - 3, 1, 1, '#ff7a9c'); P(g, x + 12, y - 1, 1, 1, '#e5d4ff');
  }

  function drawLamp(g, cx, baseY, t, lit) {
    var x = cx, y = baseY;
    P(g, x - 3, y - 2, 7, 2, '#1e2738'); P(g, x - 2, y - 4, 5, 2, '#566378');
    P(g, x - 2, y - 32, 4, 29, '#2e1b14'); P(g, x - 1, y - 31, 2, 28, '#8a5a36'); P(g, x - 1, y - 30, 1, 26, '#c98b55');
    P(g, x - 2, y - 12, 4, 2, '#26324a');
    /* curved arm */
    P(g, x, y - 35, 9, 2, '#26324a'); P(g, x, y - 35, 8, 1, '#8b9bb4'); P(g, x + 8, y - 34, 2, 4, '#26324a');
    /* lantern */
    P(g, x + 5, y - 30, 8, 10, '#26324a'); P(g, x + 6, y - 29, 6, 8, lit ? '#ffe06a' : '#28456e');
    P(g, x + 6, y - 29, 6, 1, lit ? '#fff8d0' : '#3d5c85'); P(g, x + 8, y - 29, 1, 8, '#26324a');
    P(g, x + 4, y - 31, 10, 2, '#3a2b3a'); P(g, x + 4, y - 31, 10, 1, '#8b9bb4'); P(g, x + 5, y - 21, 8, 1, '#26324a');
    if (lit) {
      var p = 0.5 + 0.5 * Math.sin(t * 3 + cx);
      P(g, x + 6, y - 24, 2, 3, '#fff8d0');
      P(g, x + 1, y - 27, 2, 1, '#ffe884'); P(g, x + 15, y - 26, 2, 1, '#ffe884');
      P(g, x + 3, y - 33, 1, 1, '#fff3b5'); P(g, x + 13, y - 34, 1, 1, '#ffd05a');
      if (p > 0.4) { P(g, x + 7, y - 35, 2, 1, '#ffe06a'); P(g, x + 2, y - 22, 1, 1, '#ffd05a'); P(g, x + 14, y - 21, 1, 1, '#fff3b5'); }
    }
    /* little flowers at base */
    P(g, x - 5, y - 2, 3, 2, '#2f8a52'); P(g, x - 4, y - 3, 1, 1, '#ffe06a'); P(g, x + 3, y - 2, 3, 2, '#1f6b4a'); P(g, x + 4, y - 3, 1, 1, '#ff7a9c');
  }

  /* ------------------------------------------------------------------ */
  /*  Tile-driven water, dock edges, surf, plazas and light              */
  /* ------------------------------------------------------------------ */
  function artIsWater(art) { return art === 'water' || art === 'sea' || art === 'river'; }
  function artIsDock(art) { return art === 'dock' || art === 'pier'; }
  function artIsStructureOverWater(art) {
    return artIsDock(art) || art === 'bridge' || art === 'broken' || art === 'plank';
  }

  function drawWaterTile(g, frame, tx, ty) {
    var sx = ((tx * TS) % 64 + 64) % 64;
    var sy = ((ty * TS) % 64 + 64) % 64;
    g.drawImage(frame, sx, sy, TS, TS, tx * TS, ty * TS, TS, TS);
  }

  function drawDockEdges(g, tx, ty, lit, dockAt) {
    var x = tx * TS, y = ty * TS;
    var L = !dockAt(tx - 1, ty), R = !dockAt(tx + 1, ty), T = !dockAt(tx, ty - 1), B = !dockAt(tx, ty + 1);
    var eD = lit ? '#4c2b1a' : '#3a2118', eL = lit ? '#ffc974' : '#e9ba7f';
    var eR = lit ? '#a86534' : '#8f5a35', eK = lit ? '#3b2013' : '#2a1710';
    if (L) { P(g, x, y, 2, 16, eD); P(g, x + 2, y, 1, 16, eL); }
    if (R) { P(g, x + 14, y, 2, 16, eD); P(g, x + 13, y, 1, 16, eR); }
    if (T) { P(g, x, y, 16, 2, eD); P(g, x, y + 2, 16, 1, eL); }
    if (B) { P(g, x, y + 14, 16, 2, eD); P(g, x, y + 13, 16, 1, eR); }
    if (L && T) P(g, x, y, 3, 3, eK);
    if (R && T) P(g, x + 13, y, 3, 3, eK);
    if (L && B) P(g, x, y + 13, 3, 3, eK);
    if (R && B) P(g, x + 13, y + 13, 3, 3, eK);
  }

  function drawDockRopesGeneral(g, camX, camY, t, lit, artAt, mapW, mapH) {
    var tx0 = Math.max(0, Math.floor(camX / TS) - 1), tx1 = Math.min(mapW - 1, Math.floor((camX + VIEW_W) / TS) + 1);
    var ty0 = Math.max(0, Math.floor(camY / TS) - 1), ty1 = Math.min(mapH - 1, Math.floor((camY + VIEW_H) / TS) + 1);
    for (var ty = ty0; ty <= ty1; ty++) {
      for (var tx = tx0; tx <= tx1; tx++) {
        if (!artIsDock(artAt(tx, ty))) continue;
        var x = tx * TS, y = ty * TS;
        var lw = artIsWater(artAt(tx - 1, ty));
        var rw = artIsWater(artAt(tx + 1, ty));
        var tw = artIsWater(artAt(tx, ty - 1));
        var bw = artIsWater(artAt(tx, ty + 1));
        if (lw && artIsDock(artAt(tx, ty + 1)) && artIsWater(artAt(tx - 1, ty + 1))) {
          drawRope(g, x + 3, y + 9, x + 3, y + 25, 1, lit);
        }
        if (lw && artIsDock(artAt(tx, ty - 1)) && artIsWater(artAt(tx - 1, ty - 1))) {
          drawRope(g, x + 3, y - 7, x + 3, y + 9, 1, lit);
        }
        if (rw && artIsDock(artAt(tx, ty + 1)) && artIsWater(artAt(tx + 1, ty + 1))) {
          drawRope(g, x + 13, y + 9, x + 13, y + 25, 1, lit);
        }
        if (rw && artIsDock(artAt(tx, ty - 1)) && artIsWater(artAt(tx + 1, ty - 1))) {
          drawRope(g, x + 13, y - 7, x + 13, y + 9, 1, lit);
        }
        if (tw && artIsDock(artAt(tx + 1, ty)) && artIsWater(artAt(tx + 1, ty - 1))) {
          drawRope(g, x + 9, y + 3, x + 25, y + 3, 1, lit);
        }
        if (bw && artIsDock(artAt(tx + 1, ty)) && artIsWater(artAt(tx + 1, ty + 1))) {
          drawRope(g, x + 9, y + 13, x + 25, y + 13, 1, lit);
        }
      }
    }
  }

  function drawPlazaDecal(camX, camY, g, artAt, mapW, mapH) {
    /* Find the largest town-square patch and inlay a compass/tide medallion. */
    var seen = {}, best = null;
    for (var ty = 0; ty < mapH; ty++) {
      for (var tx = 0; tx < mapW; tx++) {
        var key = tx + ',' + ty;
        if (seen[key] || artAt(tx, ty) !== 'plaza') continue;
        var stack = [[tx, ty]], count = 0, minX = tx, maxX = tx, minY = ty, maxY = ty;
        seen[key] = true;
        while (stack.length) {
          var cur = stack.pop(), cx0 = cur[0], cy0 = cur[1];
          count++;
          if (cx0 < minX) minX = cx0; if (cx0 > maxX) maxX = cx0;
          if (cy0 < minY) minY = cy0; if (cy0 > maxY) maxY = cy0;
          var nb = [[cx0 + 1, cy0], [cx0 - 1, cy0], [cx0, cy0 + 1], [cx0, cy0 - 1]];
          for (var n = 0; n < 4; n++) {
            var nx = nb[n][0], ny = nb[n][1], nk = nx + ',' + ny;
            if (nx < 0 || ny < 0 || nx >= mapW || ny >= mapH || seen[nk]) continue;
            if (artAt(nx, ny) !== 'plaza') continue;
            seen[nk] = true;
            stack.push([nx, ny]);
          }
        }
        if (!best || count > best.count) best = { count: count, minX: minX, maxX: maxX, minY: minY, maxY: maxY };
      }
    }
    if (!best || best.count < 10) return;
    var cx = Math.round(((best.minX + best.maxX + 1) / 2) * TS);
    var cy = Math.round(((best.minY + best.maxY + 1) / 2) * TS);
    if (camX > cx + 34 || camX + VIEW_W < cx - 34 || camY > cy + 34 || camY + VIEW_H < cy - 34) return;
    /* ring */
    for (var a = 0; a < 48; a++) {
      var ang = (a / 48) * Math.PI * 2;
      var x = Math.round(cx + Math.cos(ang) * 22), y = Math.round(cy + Math.sin(ang) * 15);
      if ((a % 4) !== 0) P(g, x - 1, y, 2, 1, a % 8 === 0 ? '#c9d8e0' : '#8ea2b5');
    }
    /* four-point wave star */
    linePx(g, cx - 18, cy, cx + 18, cy, '#8ea2b5');
    linePx(g, cx, cy - 12, cx, cy + 12, '#8ea2b5');
    linePx(g, cx - 12, cy - 8, cx + 12, cy + 8, '#6c8195');
    linePx(g, cx + 12, cy - 8, cx - 12, cy + 8, '#6c8195');
    for (var i = -15; i <= 15; i++) {
      var d = Math.abs(i);
      if (d % 3 !== 0) {
        P(g, cx + i, cy, 1, 1, d < 6 ? '#eef5f4' : '#c9d8e0');
        P(g, cx, cy + Math.round(i * 0.66), 1, 1, d < 5 ? '#eef5f4' : '#c9d8e0');
      }
    }
    discPx(g, cx, cy, 4, '#47586d'); discPx(g, cx, cy, 3, '#ffd05a'); discPx(g, cx, cy, 2, '#fff4bf');
    P(g, cx - 1, cy + 1, 2, 1, '#c08a32');
  }

  function drawWaterEdges(g, camX, camY, t, lit, artAt, mapW, mapH) {
    var x0 = Math.max(0, Math.floor(camX / TS) - 1), x1 = Math.min(mapW - 1, Math.floor((camX + VIEW_W) / TS) + 1);
    var y0 = Math.max(0, Math.floor(camY / TS) - 1), y1 = Math.min(mapH - 1, Math.floor((camY + VIEW_H) / TS) + 1);
    var shallowA = lit ? '#9bf0e4' : '#57b6cf';
    var shallowB = lit ? '#66d6dc' : '#3a9fc2';
    var shallowD = lit ? '#3aaac4' : '#2c85b5';
    var foamA = lit ? '#fff6cf' : '#e6fbff';
    for (var ty = y0; ty <= y1; ty++) {
      for (var tx = x0; tx <= x1; tx++) {
        if (!artIsWater(artAt(tx, ty))) continue;
        var wx = tx * TS, wy = ty * TS;
        var top = artAt(tx, ty - 1), left = artAt(tx - 1, ty), right = artAt(tx + 1, ty), bottom = artAt(tx, ty + 1);
        var topShore = ty > 0 && top !== 'void' && !artIsWater(top) && !artIsStructureOverWater(top);
        if (topShore) {
          var softTop = top === 'sand' || top === 'shore' || top === 'grass' || top === 'hill' || top === 'flowers' || top === 'tree';
          for (var dx = 0; dx < 16; dx += 2) {
            var gx = wx + dx;
            var m = ((gx % 16) + 16) % 16;
            if (softTop) {
              if (lit) P(g, gx, wy - 2, 2, 1, (m < 6) ? '#e8b877' : '#f2c98a');
              else P(g, gx, wy - 2, 2, 1, (m < 6) ? '#c59a63' : '#d2ab74');
              if (m < 10) P(g, gx, wy - 1, 2, 1, lit ? '#d19c5e' : '#b98d5a');
            }
            P(g, gx, wy + (m % 3 === 0 ? 0 : 1), 2, 1, shallowB);
            if (m % 4 === 0) P(g, gx, wy + 2 + (((gx / 2) | 0) % 2), 2, 1, shallowA);
            var wave = Math.sin(gx * 0.115 + t * 2.3) * 1.5 + Math.sin(gx * 0.33 - t * 1.6) * 0.9;
            var foamY = wy + Math.round(wave);
            P(g, gx, foamY, 2, 1, foamA);
            if (wave > 0.5) { P(g, gx, foamY - 1, 2, 1, COL.white); P(g, gx, foamY + 1, 2, 1, shallowA); }
            else if (wave > -0.4) P(g, gx, foamY + 1, 2, 1, shallowD);
            else if (m < 8) P(g, gx, foamY, 2, 1, '#b8e8f2');
            var laceY = wy + 6 + Math.round(Math.sin(gx * 0.2 + t * 1.8 + 1.2) * 1.6);
            if ((((gx / 2) + Math.floor(t * 3)) % 5) !== 0) P(g, gx, laceY, 2, 1, (m % 6 === 0) ? foamA : shallowA);
            if ((((gx / 2) + Math.floor(t * 2)) % 7) === 0) P(g, gx, laceY + 3, 2, 1, shallowB);
          }
          /* rounding foam curls at shore corners */
          if (left !== 'void' && !artIsWater(left) && tx > 0 && !artIsStructureOverWater(left)) {
            P(g, wx, wy + 1, 2, 2, foamA); P(g, wx + 2, wy + 3, 2, 1, shallowA);
          }
          if (right !== 'void' && !artIsWater(right) && tx < mapW - 1 && !artIsStructureOverWater(right)) {
            P(g, wx + 14, wy + 1, 2, 2, foamA); P(g, wx + 12, wy + 3, 2, 1, shallowA);
          }
        }
        var leftShore = tx > 0 && left !== 'void' && !artIsWater(left) && !artIsStructureOverWater(left);
        if (leftShore) {
          for (var dy = 1; dy < 16; dy += 4) {
            var f = Math.floor((dy + wy + t * 8) / 4) % 3;
            if (f !== 1) P(g, wx, wy + dy + (f ? 0 : 1), 2, 2, foamA);
            P(g, wx + 1, wy + dy + 2, 1, 2, shallowB);
            if (f === 0) P(g, wx + 2, wy + dy, 1, 1, COL.white);
          }
        }
        var rightShore = tx < mapW - 1 && right !== 'void' && !artIsWater(right) && !artIsStructureOverWater(right);
        if (rightShore) {
          for (var dy2 = 1; dy2 < 16; dy2 += 4) {
            var f2 = Math.floor((dy2 + wy + t * 8) / 4) % 3;
            if (f2 !== 1) P(g, wx + 14, wy + dy2 + (f2 ? 0 : 1), 2, 2, foamA);
            P(g, wx + 13, wy + dy2 + 2, 1, 2, shallowB);
            if (f2 === 0) P(g, wx + 13, wy + dy2, 1, 1, COL.white);
          }
        }
        var bottomShore = ty < mapH - 1 && bottom !== 'void' && !artIsWater(bottom) && !artIsStructureOverWater(bottom);
        if (bottomShore) {
          for (var dx2 = 1; dx2 < 16; dx2 += 4) {
            var f3 = Math.floor((dx2 + wx + t * 7) / 4) % 3;
            if (f3 !== 1) P(g, wx + dx2 + (f3 ? 0 : 1), wy + 14, 2, 2, foamA);
            P(g, wx + dx2 + 2, wy + 13, 1, 1, shallowA);
          }
        }
      }
    }
  }

  function drawLitWater(g, camX, camY, t, lit, artAt, mapW, mapH) {
    var x0 = Math.max(0, Math.floor(camX / TS)), x1 = Math.min(mapW - 1, Math.floor((camX + VIEW_W - 1) / TS));
    var y0 = Math.max(0, Math.floor(camY / TS)), y1 = Math.min(mapH - 1, Math.floor((camY + VIEW_H - 1) / TS));
    for (var ty = y0; ty <= y1; ty++) {
      for (var tx = x0; tx <= x1; tx++) {
        if (!artIsWater(artAt(tx, ty))) continue;
        var wx = tx * TS, wy = ty * TS;
        if (lit) {
          for (var row = 0; row < 2; row++) {
            var ph = hash(tx * 2 + row, ty, 92);
            var yy = wy + 2 + row * 8 + Math.floor(hash(tx, ty + row, 91) * 4);
            var speed = 0.9 + ph * 1.3;
            var cyc = Math.floor((t * speed + ph * 9 + tx * 0.41 + ty * 1.7) * 3.5);
            var sh = ((cyc % 12) + 12) % 12;
            var fx = wx + 1 + Math.floor(hash(tx + row, ty, 93) * 9);
            if (sh === 0 || sh === 1) {
              var bob = Math.round(Math.sin(t * 2 + ph * 12) * 1);
              var len = Math.min(5, 2 + Math.floor(ph * 4));
              var ex = Math.min(wx + 14, fx + len);
              P(g, fx, yy + bob, Math.max(1, ex - fx), 1, sh === 0 ? '#ffe884' : '#ffd05a');
              if (sh === 0) {
                P(g, fx + 1, yy + bob, Math.max(1, ex - fx - 2), 1, '#fff8d0');
                if (ph > 0.55) {
                  P(g, fx + ((len >> 1) | 0), yy + bob - 1, 1, 3, '#ffffff');
                  P(g, fx + ((len >> 1) | 0) - 1, yy + bob, 3, 1, '#ffffff');
                }
              }
            } else if (sh === 2 && ph > 0.35) {
              P(g, fx, yy, 2, 1, '#f4b748');
            } else if (sh === 7 && ph < 0.3) {
              P(g, fx, yy + 1, 1, 1, '#fff3b5');
            }
          }
        } else {
          for (var ur = 0; ur < 2; ur++) {
            if (hash(tx, ty + ur, 95) > 0.48) continue;
            var uph = hash(tx * 3 + ur, ty, 92);
            var ush = Math.floor((t * (0.9 + uph * 0.8) + uph * 4) * 4 + uph * 13) % 9;
            if (ush < 2) {
              var ulen = Math.min(4, 2 + Math.floor(uph * 3));
              var ufx = wx + 1 + Math.floor(hash(tx + ur, ty, 96) * 9);
              P(g, ufx, wy + 3 + ur * 7, ulen, 1, ush === 0 ? '#fff3b5' : '#ffd05a');
              if (ush === 0 && uph > 0.55) P(g, ufx + 1, wy + 3 + ur * 7, 1, 1, '#ffffff');
            }
          }
        }
      }
    }
  }

  function drawLitShafts(g, camX, camY, t, artAt, mapW, mapH) {
    /* Broad rippling golden columns of reflected beacon light over open water. */
    var tx0 = Math.max(0, Math.floor(camX / TS) - 1), tx1 = Math.min(mapW - 1, Math.floor((camX + VIEW_W) / TS) + 1);
    for (var tx = tx0; tx <= tx1; tx++) {
      if (hash(tx, 17, 217) > 0.32) continue;
      var top = -1, bottom = -1;
      for (var ty = 0; ty < mapH; ty++) {
        if (artIsWater(artAt(tx, ty))) { if (top < 0) top = ty; bottom = ty; }
      }
      if (top < 0 || bottom - top < 3) continue;
      var w = 12 + Math.floor(hash(tx, 11, 218) * 9);
      var y0 = top * TS + 6;
      var y1 = Math.min((bottom + 1) * TS + 12, mapH * TS);
      var ph = hash(tx, 5, 219) * 6.28;
      var sp = 0.88 + hash(tx, 7, 220) * 0.42;
      var cxBase = tx * TS + 8;
      if (cxBase + w < camX - 12 || cxBase - w > camX + VIEW_W + 12) continue;
      for (var y = y0; y < y1; y += 3) {
        if (y < camY - 2 || y > camY + VIEW_H + 2) continue;
        var seg = (y - y0) / 3;
        var v = (y - y0) / Math.max(1, y1 - y0);
        var flow = y * 0.12 - t * 2.8 * sp + ph;
        var wob = Math.sin(flow) * (1.4 + v * 3.2) + Math.sin(flow * 0.55 + ph * 1.4) * 1.3;
        var spread = Math.sin(y * 0.18 + t * 2.2 * sp + ph * 1.7);
        var half = Math.max(1, Math.round(w * (0.26 + 0.6 * v) * (0.55 + 0.45 * spread)));
        var cx = Math.round(cxBase + wob);
        var yy = Math.round(y);
        var gate = Math.sin(seg * 1.31 + t * 3.2 * sp + ph);
        if (gate < -0.86) { P(g, cx, yy, 2, 1, '#ffd05a'); continue; }
        var pulse = Math.sin(seg * 1.9 - t * 3.8 * sp + ph);
        var w1 = Math.max(2, Math.round(half * (0.85 + 0.22 * Math.sin(seg * 2.2 - t * 4.1 * sp))));
        P(g, cx - w1 - 1, yy, w1 * 2 + 2, 1, '#c98534');
        P(g, cx - w1, yy, w1 * 2, 1, pulse > 0.2 ? '#f7c24f' : '#e6a840');
        var w2 = Math.max(1, Math.round(w1 * 0.64));
        var ox = Math.round(Math.sin(seg * 0.7 + ph) * 1.2);
        P(g, cx - w2 + ox, yy, Math.max(1, w2), 1, pulse > 0.1 ? '#ffe27a' : '#ffd15c');
        if (pulse > 0.42) P(g, cx - w2 + ox, yy, Math.max(1, Math.round(w2 * 0.55)), 1, '#fff6c8');
        if (pulse > 0.76) P(g, cx - 1 + ox, yy, 2, 1, '#ffffff');
        if (seg % 2 === 0) {
          var tx2 = cx + w1 + 2 + Math.round(Math.sin(seg * 1.17 + t * 2.4) * 2);
          P(g, tx2, yy, 2 + (Math.floor(seg) % 3), 1, '#e2a94a');
          P(g, tx2, yy, 1, 1, '#ffe27a');
        }
      }
    }
  }

  function drawLitMotes(g, camX, camY, t, worldW, worldH) {
    /* drifting warm golden motes over a restored settlement */
    for (var i = 0; i < 28; i++) {
      var bx = hash(i, 1, 221) * Math.max(1, worldW);
      var mx = bx + Math.sin(t * (0.5 + hash(i, 5, 226) * 0.5) + i * 1.7) * 11;
      if (mx < camX - 4 || mx > camX + VIEW_W + 4) continue;
      var span = Math.min(240, Math.max(1, worldH));
      var baseY = Math.max(0, worldH - 294);
      if (baseY + span > worldH) span = Math.max(1, worldH - baseY);
      var my = baseY + ((((hash(i, 3, 223) * span - t * (4 + hash(i, 4, 224) * 5) + i * 37) % span) + span) % span);
      if (my < camY - 4 || my > camY + VIEW_H + 4) continue;
      var tw = Math.sin(t * (2.2 + hash(i, 6, 227) * 2) + i * 2.3);
      if (tw < -0.35) continue;
      var rx = Math.round(mx), ry = Math.round(my);
      if (tw > 0.72) {
        P(g, rx - 1, ry, 3, 1, '#ffe27a'); P(g, rx, ry - 1, 1, 3, '#ffe27a');
        P(g, rx, ry, 1, 1, '#fffbe0');
      } else {
        P(g, rx, ry, tw > 0.3 ? 2 : 1, 1, tw > 0.45 ? '#fff3b5' : (i % 2 === 0 ? '#ffd05a' : '#ffb64a'));
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Title background — moonlit tower, sea reflections, no lettering   */
  /* ------------------------------------------------------------------ */
  var TITLE = null;

  function paintTitleSky(g) {
    /* sky bands 0..127 */
    var bands = [
      [0, 20, '#060a1e'], [20, 40, '#0a1230'], [40, 60, '#0f1a3e'], [60, 80, '#15244c'],
      [80, 96, '#1d3059'], [96, 110, '#283d68'], [110, 120, '#344a77'], [120, 128, '#455a88']
    ];
    for (var b = 0; b < bands.length; b++) P(g, 0, bands[b][0], 256, bands[b][1] - bands[b][0], bands[b][2]);
    /* dithered transitions between bands */
    for (var d = 0; d < bands.length - 1; d++) {
      var yb = bands[d][1];
      var ca = bands[d][2], cb = bands[d + 1][2];
      for (var x = 0; x < 256; x++) {
        if ((x + yb) % 4 === 0) P(g, x, yb - 1, 1, 1, cb);
        if ((x + yb) % 4 === 2) P(g, x, yb, 1, 1, ca);
      }
    }
    /* stars — kept sparse through the upper middle so title lettering stays clean */
    var r = rng(4781);
    for (var i = 0; i < 88; i++) {
      var sx = Math.floor(r() * 256), sy = 2 + Math.floor(r() * 104);
      var inTitleZone = (sx > 34 && sx < 222 && sy > 16 && sy < 84);
      if (inTitleZone && r() < 0.82) continue;
      if (sy > 112 && r() < 0.5) continue;
      var kind = r();
      var col = kind < 0.55 ? '#586a9c' : (kind < 0.82 ? '#93a3d2' : (kind < 0.94 ? '#dbe6ff' : '#fff1c4'));
      P(g, sx, sy, 1, 1, col);
      if (kind > 0.9 && !inTitleZone) {
        P(g, sx - 1, sy, 1, 1, '#4e6094'); P(g, sx + 1, sy, 1, 1, '#4e6094');
        P(g, sx, sy - 1, 1, 1, '#4e6094'); P(g, sx, sy + 1, 1, 1, '#4e6094');
      }
    }
    /* moon near the horizon, left */
    var mx = 46, my = 100;
    /* dithered halo */
    for (var hy = -20; hy <= 20; hy++) {
      for (var hx = -20; hx <= 20; hx++) {
        var dd = Math.sqrt(hx * hx + hy * hy);
        if (dd > 11.6 && dd < 19.5) {
          if ((hx + hy + 400) % 2 === 0 && dd < 15.5) P(g, mx + hx, my + hy, 1, 1, '#2c3f70');
          else if ((hx * 2 + hy + 400) % 3 === 0 && dd > 13.5) P(g, mx + hx, my + hy, 1, 1, '#22345f');
        }
      }
    }
    discPx(g, mx, my, 11, '#f4eccb');
    discPx(g, mx, my, 10, '#f8f1d4');
    /* shading lower-right */
    for (var sy2 = 1; sy2 <= 10; sy2++) {
      var half = Math.floor(Math.sqrt(121 - sy2 * sy2));
      P(g, mx + Math.max(0, half - 5), my + sy2, Math.min(6, half), 1, '#d7d1b1');
      if (sy2 > 5) P(g, mx - half + 2, my + sy2, Math.max(1, half), 1, '#e6dfbe');
    }
    P(g, mx - 6, my - 8, 4, 3, '#fffbe6'); P(g, mx - 8, my - 5, 2, 2, '#fffbe6');
    /* craters */
    P(g, mx - 3, my - 2, 3, 2, '#cbc4a4'); P(g, mx + 3, my + 3, 3, 3, '#c3bc9c'); P(g, mx - 1, my + 5, 2, 2, '#cbc4a4');
    P(g, mx + 5, my - 4, 2, 2, '#d1cbaa'); P(g, mx - 6, my + 2, 2, 1, '#d1cbaa');
  }

  function paintTitleTower(g) {
    /* 88 x 68 layer, drawn at world (132, 62): horizon at local y = 66 */
    var INK = '#070e24', INK2 = '#0c1734', EDGE = '#1b2c55', EDGE2 = '#2c4374', GLINT = '#122246';
    /* distant headland at right, low on the horizon */
    var hh = [[60, 64], [62, 62], [65, 61], [68, 60], [72, 61], [76, 60], [81, 62], [86, 63], [87, 66], [60, 66]];
    for (var i = 0; i < hh.length - 1; i++) {
      P(g, hh[i][0], hh[i][1], hh[i + 1][0] - hh[i][0], 66 - hh[i][1], INK2);
    }
    P(g, 64, 59, 1, 3, INK2); P(g, 65, 58, 2, 1, INK2); P(g, 74, 57, 1, 5, INK2); P(g, 75, 56, 2, 1, INK2); P(g, 77, 59, 1, 3, INK2);
    P(g, 83, 58, 1, 5, INK2); P(g, 84, 57, 2, 1, INK2);
    /* rocky islet */
    var rock = [
      [8, 66], [10, 63], [13, 62], [15, 60], [18, 61], [21, 58], [25, 59], [28, 56], [33, 55],
      [38, 56], [43, 55], [48, 56], [52, 58], [56, 57], [59, 60], [63, 60], [66, 62], [70, 63], [74, 66]
    ];
    for (var rx = 8; rx < 74; rx++) {
      var top = 66;
      for (var k = 0; k < rock.length - 1; k++) {
        if (rx >= rock[k][0] && rx < rock[k + 1][0]) {
          var u = (rx - rock[k][0]) / Math.max(1, rock[k + 1][0] - rock[k][0]);
          top = Math.round(rock[k][1] + (rock[k + 1][1] - rock[k][1]) * u);
          break;
        }
      }
      P(g, rx, top, 1, 66 - top, INK);
      if (rx % 5 === 1) P(g, rx, top, 1, 2, EDGE);
      if (rx % 7 === 3) P(g, rx, top + 2, 1, 1, GLINT);
    }
    /* moonlit rim on the islet's left shoulders */
    P(g, 15, 60, 3, 1, EDGE); P(g, 21, 58, 3, 1, EDGE); P(g, 28, 56, 4, 1, EDGE); P(g, 38, 56, 4, 1, EDGE);
    /* tower silhouette: centre x = 40, base at y = 60 */
    /* left flanking turret */
    P(g, 25, 46, 8, 15, INK); P(g, 24, 45, 10, 2, INK);
    for (var ty = 0; ty < 10; ty++) {
      var half = 1 + Math.round(ty * 0.45);
      P(g, 29 - half, 36 + ty, half * 2 + 1, 1, INK);
      P(g, 29 - half, 36 + ty, 1, 1, EDGE);
    }
    P(g, 29, 33, 1, 3, INK);
    /* right flanking turret */
    P(g, 47, 48, 8, 13, INK); P(g, 46, 47, 10, 2, INK);
    for (var ty2 = 0; ty2 < 9; ty2++) {
      var half2 = 1 + Math.round(ty2 * 0.45);
      P(g, 51 - half2, 39 + ty2, half2 * 2 + 1, 1, INK);
      P(g, 51 - half2, 39 + ty2, 1, 1, EDGE2);
    }
    P(g, 51, 36, 1, 3, INK);
    /* central keep */
    P(g, 31, 43, 18, 18, INK);
    P(g, 31, 43, 1, 18, EDGE); P(g, 32, 44, 1, 15, EDGE2);
    /* battlements */
    for (var bx = 31; bx < 49; bx += 4) { P(g, bx, 40, 3, 4, INK); P(g, bx, 40, 1, 2, EDGE); }
    P(g, 31, 43, 18, 1, INK);
    /* central spire */
    for (var dy = 0; dy < 19; dy++) {
      var tt = dy / 18;
      var half3 = 1 + Math.round(tt * 7.5);
      var yy = 22 + dy;
      P(g, 40 - half3, yy, half3 * 2 + 1, 1, INK);
      P(g, 40 - half3, yy, 1, 1, dy < 12 ? EDGE2 : EDGE);
      if (dy % 4 === 0 && half3 > 2) P(g, 40 - half3 + 2, yy, Math.max(1, half3 - 2), 1, EDGE);
    }
    P(g, 40, 19, 1, 4, INK);
    /* a few sleeping windows */
    P(g, 36, 48, 1, 3, GLINT); P(g, 43, 50, 1, 2, '#1a3558');
    P(g, 33, 46, 1, 2, '#0f2244'); P(g, 29, 50, 1, 2, '#16305a'); P(g, 51, 52, 1, 2, GLINT);
    P(g, 40, 33, 1, 2, '#1d3d66'); P(g, 39, 34, 3, 1, '#142c50');
    /* base shadow line */
    P(g, 22, 60, 46, 2, INK);
  }

  function paintTitleSea(g) {
    /* 256 x 112, y offset = 128 */
    var bands = [
      [0, 4, '#4a5f8e'], [4, 14, '#2e4a7a'], [14, 28, '#233d6b'], [28, 46, '#1b3160'],
      [46, 68, '#152854'], [68, 90, '#101f47'], [90, 112, '#0b1839']
    ];
    for (var b = 0; b < bands.length; b++) P(g, 0, bands[b][0], 256, bands[b][1] - bands[b][0], bands[b][2]);
    for (var d = 0; d < bands.length - 1; d++) {
      var yb = bands[d][1], ca = bands[d][2], cb = bands[d + 1][2];
      for (var x = 0; x < 256; x++) {
        if ((x + yb) % 4 === 0) P(g, x, yb - 1, 1, 1, cb);
        if ((x + yb) % 4 === 2) P(g, x, yb, 1, 1, ca);
      }
    }
    /* horizon gleam */
    P(g, 0, 0, 256, 1, '#7d8fba');
    for (var hx = 0; hx < 256; hx += 3) P(g, hx + 1, 0, 1, 1, '#a5b2d4');
    /* static long swells */
    var r = rng(8823);
    for (var i = 0; i < 46; i++) {
      var sx = Math.floor(r() * 250), sy = 4 + Math.floor(r() * 104), len = 4 + Math.floor(r() * 12);
      P(g, sx, sy, len, 1, sy < 30 ? '#2b4878' : (sy < 62 ? '#213a69' : '#182c58'));
    }
    /* dark foreground headlands in the lower corners, leaving the centre calm */
    var left = [[0, 112], [0, 94], [5, 92], [10, 96], [14, 95], [18, 100], [24, 101], [28, 106], [34, 108], [38, 112]];
    for (var lx = 0; lx < 38; lx++) {
      var lt = 112;
      for (var k = 0; k < left.length - 1; k++) {
        if (lx >= left[k][0] && lx < left[k + 1][0]) {
          var u = (lx - left[k][0]) / Math.max(1, left[k + 1][0] - left[k][0]);
          lt = Math.round(left[k][1] + (left[k + 1][1] - left[k][1]) * u);
          break;
        }
      }
      P(g, lx, lt, 1, 112 - lt, '#060b1c');
      if (lx === 5 || lx === 14 || lx === 24) P(g, lx, lt, 1, 2, '#14224a');
    }
    var right = [[218, 112], [222, 107], [228, 104], [234, 105], [239, 100], [245, 98], [250, 94], [256, 93], [256, 112]];
    for (var rx = 218; rx < 256; rx++) {
      var rt = 112;
      for (var k2 = 0; k2 < right.length - 1; k2++) {
        if (rx >= right[k2][0] && rx < right[k2 + 1][0]) {
          var u2 = (rx - right[k2][0]) / Math.max(1, right[k2 + 1][0] - right[k2][0]);
          rt = Math.round(right[k2][1] + (right[k2 + 1][1] - right[k2][1]) * u2);
          break;
        }
      }
      P(g, rx, rt, 1, 112 - rt, '#060b1c');
      if (rx === 239 || rx === 250) P(g, rx, rt, 1, 2, '#14224a');
    }
    /* little pines on the left headland */
    for (var p = 0; p < 4; p++) {
      var px = 6 + p * 7, py = 96 - (p % 2) * 3;
      P(g, px, py - 8, 1, 8, '#060b1c'); P(g, px - 2, py - 6, 5, 2, '#060b1c'); P(g, px - 3, py - 3, 7, 2, '#060b1c'); P(g, px - 1, py - 9, 3, 2, '#060b1c');
    }
  }

  function buildTitle() {
    TITLE = {};
    TITLE.sky = mkCanvas(256, 128); paintTitleSky(TITLE.sky.getContext('2d'));
    TITLE.tower = mkCanvas(88, 68); paintTitleTower(TITLE.tower.getContext('2d'));
    TITLE.sea = mkCanvas(256, 112); paintTitleSea(TITLE.sea.getContext('2d'));
  }

  function drawTitleCloud(g, x, y, w, h, colDark, colLight, colRim) {
    /* chunky horizontal cloud with a moonlit rim */
    P(g, x + w * 0.2, y, w * 0.6, h, colDark);
    P(g, x, y + h * 0.35, w, h * 0.65, colDark);
    P(g, x + w * 0.14, y + 1, w * 0.4, 1, colLight);
    P(g, x + w * 0.05, y + Math.ceil(h * 0.35), w * 0.36, 1, colRim);
    P(g, x + w * 0.55, y + Math.ceil(h * 0.35) + 1, w * 0.3, 1, colLight);
    P(g, x + 1, y + h - 1, w - 2, 1, '#14214a');
  }

  function drawTitle(ctx, t) {
    if (!TITLE) buildTitle();
    t = +t || 0;
    ctx.save();
    ctx.drawImage(TITLE.sky, 0, 0);

    /* twinkling stars */
    var tw = [[18, 14, 0.3], [78, 9, 1.7], [132, 18, 2.4], [212, 12, 0.9], [236, 36, 3.1], [28, 68, 2.0],
      [92, 96, 1.2], [118, 104, 2.8], [228, 82, 0.4], [148, 6, 2.2], [60, 42, 1.1], [200, 64, 2.6], [12, 46, 1.3], [246, 104, 0.7]];
    for (var i = 0; i < tw.length; i++) {
      var s = Math.sin(t * (1.4 + (i % 3) * 0.5) + tw[i][2]);
      if (s > 0.25) {
        P(ctx, tw[i][0], tw[i][1], 1, 1, s > 0.7 ? '#ffffff' : '#b9c8f0');
        if (s > 0.78) { P(ctx, tw[i][0] - 1, tw[i][1], 1, 1, '#7288bc'); P(ctx, tw[i][0] + 1, tw[i][1], 1, 1, '#7288bc'); P(ctx, tw[i][0], tw[i][1] - 1, 1, 1, '#7288bc'); P(ctx, tw[i][0], tw[i][1] + 1, 1, 1, '#7288bc'); }
      }
    }
    /* low clouds drifting past the horizon (kept away from the title block) */
    var drift = (t * 2.2) % 300;
    drawTitleCloud(ctx, ((10 + drift) % 300) - 40, 112, 46, 7, '#1b2b56', '#2e4171', '#586b98');
    drawTitleCloud(ctx, ((170 + drift * 0.6) % 320) - 46, 116, 38, 5, '#182750', '#283b68', '#485b88');
    drawTitleCloud(ctx, ((250 - drift * 0.8) % 310) - 40, 106, 30, 5, '#1d2e5a', '#33477a', '#6678a4');
    /* moon shimmer halo pulse */
    var mp = 0.5 + 0.5 * Math.sin(t * 1.3);
    P(ctx, 46 - 19, 100, 2, 1, mp > 0.5 ? '#33477a' : '#243763');
    P(ctx, 46 + 18, 99, 2, 1, mp > 0.5 ? '#33477a' : '#243763');
    P(ctx, 46, 100 - 19, 1, 2, '#2c3f70');

    /* distant tower + islet layer */
    ctx.drawImage(TITLE.tower, 132, 62);

    /* sea */
    ctx.drawImage(TITLE.sea, 0, 128);

    /* animated wave crests across the sea */
    for (var row = 0; row < 20; row++) {
      var yy = 131 + row * 5 + (row % 2);
      var speed = 4 + row * 0.35;
      var col = row < 4 ? '#4f6fa0' : (row < 9 ? '#3a5c92' : (row < 14 ? '#2c4c82' : '#203c70'));
      var nDashes = row < 16 ? 5 : 3;
      for (var k = 0; k < nDashes; k++) {
        var ph = hash(row, k, 301);
        var xx = ((ph * 320 + t * speed * (0.7 + ph * 0.5)) % 300) - 20;
        var len = 3 + Math.floor(hash(row, k, 302) * 7);
        var y2 = yy + Math.floor(hash(row, k, 303) * 3);
        /* keep the press-start band calm in the middle */
        if (y2 > 194 && y2 < 228 && xx > 64 && xx < 192 && k % 2 === 0) continue;
        P(ctx, Math.round(xx), y2, len, 1, col);
        if (hash(row, k, 304) > 0.55) P(ctx, Math.round(xx) + 1, y2, Math.max(1, len - 3), 1, row < 8 ? '#7ea0c8' : '#466795');
      }
    }
    /* moon reflection column */
    for (var mr = 0; mr < 26; mr++) {
      var my = 131 + mr * 3;
      var width = Math.max(1, Math.round(9 - mr * 0.26 + Math.sin(t * 1.5 + mr * 0.8) * 1.4));
      var off = Math.round(Math.sin(t * 2.1 + mr * 1.3) * 2.4);
      if (mr > 20 && (mr + Math.floor(t * 3)) % 2 === 0) continue;
      var c1 = mr < 8 ? '#e9e2c2' : (mr < 16 ? '#b7c0d4' : '#6f8ab4');
      var c2 = mr < 8 ? '#fff7d8' : (mr < 16 ? '#8fa3c8' : '#52709e');
      P(ctx, 46 + off - width, my, width * 2, 1, c1);
      P(ctx, 46 + off - Math.max(1, width - 3), my, Math.max(2, width - 3), 1, c2);
      if (mr % 4 === 1) P(ctx, 46 + off + width - 2, my, 2, 1, '#ffffff');
      if (mr % 3 === 0) P(ctx, 46 + off - width - 3, my + 1, 3, 1, '#4a6a9c');
    }
    /* dark tower reflection, broken by ripples */
    for (var tr = 0; tr < 16; tr++) {
      var ty = 131 + tr * 3;
      var tw2 = tr < 4 ? 22 : Math.max(5, 18 - tr);
      var toff = Math.round(Math.sin(t * 1.8 + tr * 1.1) * 2);
      if ((tr + Math.floor(t * 2.5)) % 5 === 0) continue;
      P(ctx, 158 + toff, ty, tw2, 1, tr < 5 ? '#0a1532' : '#0d1b3e');
      P(ctx, 160 + toff + (tr % 3), ty + 1, Math.max(3, tw2 - 5), 1, '#122348');
    }
    /* islet surf ring at the horizon */
    for (var sx2 = 140; sx2 < 216; sx2 += 3) {
      var sh = Math.sin(sx2 * 0.37 + t * 2.6);
      if (sh > -0.1) P(ctx, sx2, 128 + (sh > 0.55 ? 1 : 0), 2, 1, sh > 0.55 ? '#e6f4fa' : '#93b6d4');
      if (sh > 0.8) P(ctx, sx2, 127, 1, 1, '#ffffff');
      if (sh < -0.6) P(ctx, sx2 + 1, 130, 2, 1, '#6f9bc4');
    }
    /* a few glints near the lower corners */
    var gl = Math.floor(t * 4) % 6;
    P(ctx, 8 + gl, 224, 4, 1, '#3a5a8c'); P(ctx, 236 - gl, 214, 3, 1, '#3a5a8c');
    P(ctx, 18, 228 + (gl % 2), 5, 1, '#2f4c7e'); P(ctx, 226, 226, 4, 1, '#2f4c7e');
    P(ctx, 4, 206, 2, 1, '#5a7aa8'); P(ctx, 248, 190, 2, 1, '#5a7aa8');

    ctx.restore();
  }

  /* ------------------------------------------------------------------ */
  /*  init + village renderer (Atlas / Book driven)                      */
  /* ------------------------------------------------------------------ */
  /* ------------------------------------------------------------------ */
  /*  init + village renderer (Atlas / Book driven)                      */
  /* ------------------------------------------------------------------ */
  function ensureInit() {
    if (TILES) return;
    buildTiles();
    buildAldric();
    buildNature();
    buildNatureLit();
    buildHouses();
    buildGate();
    buildProps();
    buildTitle();
  }

  var cam = { x: 0, y: 0, init: false, lastT: 0, lastFootX: 0, lastFootY: 0, mapId: '' };

  function drawPlayer(g, x, y, facing, step) {
    var fx = Math.round((x + 0.5) * TS);
    var fy = Math.round((y + 0.5) * TS);
    var dir = (facing === 'up' || facing === 'left' || facing === 'right') ? facing : 'down';
    var frame = (step === 1 || step === 2) ? step : 0;
    var spr = ALDRIC[dir][frame];
    g.drawImage(spr, fx - 8, fy - 24);
  }

  function drawVillager(gc, sx, sy, style, phase, t, pose) {
    var bob;
    if (pose === 'seated') bob = 0;
    else if (pose === 'working') bob = (Math.sin(t * 5.2 + phase) > 0.3) ? -1 : 0;
    else bob = (Math.sin(t * 2.4 + phase) > 0.55) ? -1 : 0;
    var ox = Math.round(sx) - 8;
    var oy = Math.round(sy) - 24 + bob;
    var baseY = Math.round(sy);
    function D(lx, ly, w, h, c) {
      gc.fillStyle = c;
      gc.fillRect(Math.round(ox + lx), Math.round(oy + ly), Math.round(w), Math.round(h));
    }
    function px(x, y, w, h, c) {
      gc.fillStyle = c;
      gc.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    }
    var O = '#161a2c';
    var SKIN = '#f6cc9e';
    var SKD = '#cf946b';
    var EYE = '#20233a';
    var BOOT = '#3a2a2c';
    var BHI = '#5c4038';

    px(sx - 5, baseY - 2, 10, 2, '#1b3040');
    px(sx - 3, baseY, 6, 1, '#1b3040');
    if (pose === 'seated' && style !== 'cat' && style !== 'dog') {
      px(sx + 2, baseY - 18, 2, 15, '#3a2118');
      px(sx + 3, baseY - 17, 1, 13, '#8a5a36');
      px(sx - 5, baseY - 9, 12, 2, '#3a2118');
      px(sx - 4, baseY - 9, 10, 1, '#a2683d');
      px(sx - 4, baseY - 3, 2, 4, '#3a2118');
      px(sx + 3, baseY - 3, 2, 4, '#3a2118');
    }

    if (style === 'cat') {
      var catC = '#d9954f', catD = '#a86a32', catL = '#f4c98a', catW = '#fff4dc';
      var tail = Math.round(Math.sin(t * 3 + phase));
      px(sx - 6, baseY - 7, 9, 5, catC);
      px(sx - 5, baseY - 8, 7, 1, catL);
      px(sx - 4, baseY - 3, 2, 2, catD); px(sx + 1, baseY - 3, 2, 2, catD);
      px(sx + 2, baseY - 11, 6, 6, catC);
      px(sx + 3, baseY - 12, 1, 2, catD); px(sx + 6, baseY - 12, 1, 2, catD);
      px(sx + 3, baseY - 9, 2, 2, EYE); px(sx + 6, baseY - 9, 1, 2, EYE);
      px(sx + 4, baseY - 7, 3, 2, catW);
      px(sx - 7, baseY - 10 + tail, 3, 1, catD);
      px(sx - 8, baseY - 9 + tail, 1, 2, catD);
      if (pose === 'seated') { px(sx - 4, baseY - 6, 5, 4, catC); px(sx - 5, baseY - 3, 6, 2, catL); }
      return;
    }
    if (style === 'dog') {
      var dogC = '#8a6a4a', dogD = '#5c4430', dogL = '#c9a67a';
      var wag = Math.round(Math.sin(t * 5 + phase) * 1.5);
      px(sx - 7, baseY - 11, 12, 7, dogC);
      px(sx - 6, baseY - 10, 9, 2, dogL);
      px(sx + 4, baseY - 15, 6, 6, dogC);
      px(sx + 3, baseY - 16, 2, 4, dogD); px(sx + 8, baseY - 16, 2, 4, dogD);
      px(sx + 5, baseY - 13, 1, 1, EYE); px(sx + 8, baseY - 13, 1, 1, EYE);
      px(sx + 9, baseY - 11, 2, 2, dogD);
      px(sx - 6, baseY - 4, 2, 4, dogD); px(sx - 2, baseY - 4, 2, 4, dogD);
      px(sx + 1, baseY - 4, 2, 4, dogD); px(sx + 4, baseY - 4, 2, 4, dogD);
      px(sx - 9, baseY - 12 + wag, 3, 2, dogC); px(sx - 10, baseY - 14 + wag, 2, 2, dogD);
      if (pose === 'seated') { px(sx - 4, baseY - 9, 6, 7, dogC); px(sx - 5, baseY - 3, 7, 2, dogL); }
      return;
    }
    if (style === 'child') {
      px(sx - 4, baseY - 2, 8, 2, '#1b3040');
      px(sx - 3, baseY - 15, 6, 7, O);
      px(sx - 2, baseY - 14, 4, 5, '#d9a441');
      px(sx - 2, baseY - 11, 4, 1, '#7a4a22');
      px(sx - 2, baseY - 8, 2, 4, '#2f4a66'); px(sx + 1, baseY - 8, 2, 4, '#2f4a66');
      px(sx - 3, baseY - 4, 2, 2, BOOT); px(sx + 1, baseY - 4, 2, 2, BOOT);
      px(sx - 4, baseY - 14, 2, 4, '#c08c37'); px(sx + 2, baseY - 14, 2, 4, '#c08c37');
      px(sx - 3, baseY - 21, 6, 7, O);
      px(sx - 2, baseY - 20, 4, 4, SKIN);
      px(sx - 2, baseY - 21, 4, 2, '#8a5a3c');
      px(sx - 1, baseY - 18, 1, 1, EYE); px(sx + 1, baseY - 18, 1, 1, EYE);
      px(sx - 2, baseY - 16, 1, 1, SKD); px(sx + 1, baseY - 16, 1, 1, SKD);
      return;
    }
    if (style === 'fisher') {
      D(4, 10, 8, 9, O);
      D(4, 19, 3, 5, O); D(9, 19, 3, 5, O);
      D(5, 11, 6, 7, '#d9a441'); D(5, 11, 2, 6, '#f2c66b');
      D(5, 16, 6, 1, '#7a4a22');
      D(5, 19, 2, 3, '#2f4a66'); D(10, 19, 2, 3, '#2f4a66');
      D(4, 22, 3, 1, BOOT); D(9, 22, 3, 1, BOOT); D(5, 21, 2, 1, BHI); D(10, 21, 2, 1, BHI);
      D(3, 12, 2, 4, '#c08c37'); D(7, 12, 2, 4, '#c08c37');
      D(5, 4, 6, 6, O); D(6, 5, 4, 4, SKIN); D(6, 8, 4, 2, '#8a5a3c');
      D(6, 5, 4, 1, '#8a5a3c'); D(7, 6, 1, 1, EYE); D(9, 6, 1, 1, EYE); D(6, 7, 1, 1, SKD); D(10, 7, 1, 1, SKD);
      D(4, 2, 8, 3, '#2f6f9e'); D(5, 2, 5, 1, '#6fb5cf'); D(4, 4, 8, 1, '#1f4f78');
      D(13, 2, 1, 20, '#c9a46a'); D(13, 3, 2, 1, '#d8edf2');
      return;
    }
    if (style === 'guard') {
      D(3, 10, 10, 10, O);
      D(4, 19, 3, 5, O); D(9, 19, 3, 5, O);
      D(4, 11, 8, 7, '#7f90a8'); D(4, 11, 2, 6, '#b4c2d2'); D(5, 18, 6, 1, '#26324a');
      D(5, 19, 2, 3, '#39465c'); D(10, 19, 2, 3, '#39465c');
      D(4, 22, 3, 1, BOOT); D(9, 22, 3, 1, BOOT);
      D(1, 11, 3, 5, '#7f90a8'); D(12, 11, 3, 5, '#7f90a8');
      D(5, 5, 6, 5, O); D(5, 4, 6, 3, '#9baec4'); D(6, 4, 4, 1, '#dbe4ec');
      D(6, 6, 4, 3, SKIN); D(7, 7, 1, 1, EYE); D(9, 7, 1, 1, EYE); D(6, 9, 4, 1, '#4a5a74');
      D(13, 2, 1, 20, '#8a5a36'); D(12, 0, 3, 3, '#dbe4ec'); D(13, 0, 1, 3, '#ffffff');
      D(6, 2, 4, 2, '#d8343e');
      return;
    }
    if (style === 'sailor') {
      D(4, 10, 8, 9, O);
      D(4, 19, 3, 5, O); D(9, 19, 3, 5, O);
      D(5, 11, 6, 7, '#e8e0c8');
      D(5, 12, 6, 1, '#2f5d8c'); D(5, 14, 6, 1, '#2f5d8c'); D(5, 16, 6, 1, '#2f5d8c');
      D(5, 18, 6, 1, '#7a2f3c');
      D(5, 19, 2, 3, '#2f4a66'); D(10, 19, 2, 3, '#2f4a66');
      D(4, 22, 3, 1, BOOT); D(9, 22, 3, 1, BOOT);
      D(3, 12, 2, 4, '#d9c9a8'); D(11, 12, 2, 4, '#d9c9a8');
      D(5, 5, 6, 5, O); D(6, 6, 4, 3, SKIN); D(7, 7, 1, 1, EYE); D(9, 7, 1, 1, EYE);
      D(5, 4, 6, 2, '#d8343e'); D(4, 5, 1, 2, '#d8343e'); D(6, 4, 4, 1, '#ff6a55');
      D(13, 5, 1, 17, '#c9a46a');
      return;
    }
    if (style === 'worker') {
      D(4, 10, 8, 9, O);
      D(4, 19, 3, 5, O); D(9, 19, 3, 5, O);
      D(5, 11, 6, 7, '#8a6a4a'); D(5, 11, 2, 6, '#b38e66');
      D(5, 16, 6, 1, '#4a3a2c'); D(5, 18, 6, 1, '#d9b25c');
      D(5, 19, 2, 3, '#4a3a2c'); D(10, 19, 2, 3, '#4a3a2c');
      D(4, 22, 3, 1, BOOT); D(9, 22, 3, 1, BOOT);
      D(3, 12, 2, 4, '#8a6a4a'); D(11, 12, 2, 4, '#8a6a4a');
      D(5, 5, 6, 5, O); D(6, 6, 4, 3, SKIN); D(5, 4, 6, 2, '#6a8a4a'); D(6, 4, 4, 1, '#9bc074');
      D(7, 7, 1, 1, EYE); D(9, 7, 1, 1, EYE);
      D(13, 8, 1, 14, '#8a5a36'); D(11, 6, 4, 2, '#8d9bb0'); D(12, 6, 2, 1, '#dbe4ec');
      return;
    }
    if (style === 'scholar' || style === 'priest') {
      var robe = style === 'priest' ? '#e8e0c8' : '#6f4bc4';
      var robeL = style === 'priest' ? '#fff8e0' : '#9a7be6';
      var robeD = style === 'priest' ? '#b9a878' : '#5c3b9e';
      D(4, 11, 8, 10, O);
      D(5, 12, 6, 8, robe); D(5, 12, 2, 6, robeL);
      D(5, 18, 6, 1, style === 'priest' ? '#d9b25c' : '#ffd35a');
      D(4, 21, 3, 1, BOOT); D(9, 21, 3, 1, BOOT);
      D(3, 13, 2, 4, robeD); D(11, 13, 2, 4, robeD);
      D(5, 5, 6, 5, O); D(6, 6, 4, 3, SKIN);
      D(7, 7, 1, 1, EYE); D(9, 7, 1, 1, EYE);
      if (style === 'priest') { D(6, 4, 4, 2, '#e8e0c8'); D(6, 9, 4, 2, '#d8d0b8'); }
      else { D(6, 9, 4, 2, '#e2dcc8'); D(3, 2, 10, 2, '#5c3b9e'); D(5, 4, 6, 1, '#4a2f85'); D(6, 1, 4, 1, '#ffd35a'); D(6, 2, 3, 1, '#8a67d8'); }
      D(11, 15, 3, 3, '#e9d9a8'); D(11, 15, 3, 1, '#8a5a3c');
      return;
    }
    if (style === 'innkeeper') {
      D(4, 10, 8, 9, O);
      D(4, 19, 3, 5, O); D(9, 19, 3, 5, O);
      D(5, 11, 6, 8, '#d9e6df'); D(5, 11, 2, 6, '#f6fff8');
      D(5, 16, 6, 1, '#7a4a22'); D(4, 18, 8, 2, '#8a5a3c');
      D(5, 19, 2, 3, '#2f4a66'); D(10, 19, 2, 3, '#2f4a66');
      D(4, 22, 3, 1, BOOT); D(9, 22, 3, 1, BOOT);
      D(3, 12, 2, 4, '#b9c9c0'); D(11, 12, 2, 4, '#b9c9c0');
      D(5, 5, 6, 5, O); D(6, 6, 4, 3, SKIN);
      D(5, 4, 6, 2, '#8a5a3c'); D(6, 4, 4, 1, '#c98b55');
      D(7, 7, 1, 1, EYE); D(9, 7, 1, 1, EYE); D(7, 9, 1, 1, '#b76a58');
      return;
    }
    if (style === 'smith') {
      D(3, 10, 10, 10, O);
      D(4, 19, 3, 5, O); D(9, 19, 3, 5, O);
      D(4, 11, 8, 8, '#6a4029'); D(4, 11, 2, 7, '#a2683d');
      D(6, 14, 5, 5, '#e8dcc8'); D(6, 14, 1, 5, '#fff8e8');
      D(4, 18, 8, 1, '#3a2118');
      D(5, 19, 2, 3, '#39465c'); D(10, 19, 2, 3, '#39465c');
      D(4, 22, 3, 1, BOOT); D(9, 22, 3, 1, BOOT);
      D(2, 12, 3, 5, '#8a5a3c'); D(11, 12, 3, 5, '#8a5a3c');
      D(5, 5, 6, 5, O); D(5, 4, 6, 3, '#3a2a2c'); D(6, 6, 4, 4, SKIN);
      D(7, 7, 1, 1, EYE); D(9, 7, 1, 1, EYE); D(6, 9, 4, 2, '#4a2e22');
      D(13, 8, 1, 14, '#6a4029'); D(11, 6, 5, 3, '#8d9bb0'); D(12, 7, 3, 1, '#dbe4ec');
      return;
    }
    if (style === 'shopkeeper') {
      D(4, 10, 8, 9, O);
      D(4, 19, 3, 5, O); D(9, 19, 3, 5, O);
      D(5, 11, 6, 8, '#7a8f5a'); D(5, 11, 2, 6, '#a8c07a');
      D(5, 15, 6, 1, '#3f5a2c'); D(5, 18, 6, 1, '#d9b25c');
      D(5, 19, 2, 3, '#4a3a2c'); D(10, 19, 2, 3, '#4a3a2c');
      D(4, 22, 3, 1, BOOT); D(9, 22, 3, 1, BOOT);
      D(3, 12, 2, 4, '#5f7045'); D(11, 12, 2, 4, '#5f7045');
      D(5, 5, 6, 5, O); D(6, 6, 4, 3, SKIN);
      D(5, 4, 6, 2, '#5a3a2c'); D(6, 4, 4, 1, '#8a5a3c');
      D(7, 7, 1, 1, EYE); D(9, 7, 1, 1, EYE); D(7, 9, 1, 1, '#b76a58');
      D(12, 16, 3, 4, '#d9b25c'); D(13, 15, 1, 1, '#fff4bf');
      return;
    }
    if (style === 'tavern') {
      D(4, 11, 8, 8, O);
      D(4, 19, 3, 4, O); D(9, 19, 3, 4, O);
      D(5, 12, 6, 6, '#e8e0c8');
      D(6, 13, 4, 6, '#8a5a3c'); D(6, 13, 2, 5, '#b98250');
      D(5, 18, 6, 1, '#5a3a2c');
      D(5, 19, 2, 3, '#3a3a5e'); D(10, 19, 2, 3, '#3a3a5e');
      D(4, 22, 3, 1, BOOT); D(9, 22, 3, 1, BOOT);
      D(3, 12, 2, 3, '#d9d0b4'); D(11, 12, 2, 4, '#d9d0b4');
      D(5, 5, 6, 6, O); D(6, 6, 4, 4, SKIN);
      D(5, 4, 6, 2, '#a34a2e'); D(4, 5, 1, 3, '#a34a2e');
      D(7, 7, 1, 1, EYE); D(9, 7, 1, 1, EYE); D(7, 9, 2, 1, '#b76a58');
      D(12, 14, 3, 3, '#c9a46a'); D(12, 14, 3, 1, '#fff2c8'); D(13, 15, 1, 2, '#8a5a3c');
      return;
    }
    /* traveler */
    D(4, 10, 8, 11, O);
    D(4, 20, 3, 3, O); D(9, 20, 3, 3, O);
    D(5, 11, 6, 8, '#3f9c56'); D(5, 18, 6, 1, '#a4e27f');
    D(5, 12, 1, 5, '#62bd7c');
    D(5, 20, 2, 2, '#5a4028'); D(10, 20, 2, 2, '#5a4028');
    D(4, 22, 3, 1, BOOT); D(9, 22, 3, 1, BOOT);
    D(2, 12, 3, 5, '#a2683d'); D(4, 12, 1, 5, '#6a4029');
    D(11, 12, 2, 4, '#3f9c56');
    D(4, 4, 8, 6, '#2f7d52'); D(6, 5, 4, 4, SKIN);
    D(5, 4, 5, 1, '#62bd7c'); D(7, 6, 1, 1, EYE); D(9, 6, 1, 1, EYE);
    D(12, 5, 1, 18, '#c9a46a'); D(11, 4, 3, 2, '#ffd05a');
  }

  var NPC_STYLES = {
    maren: 'maren',
    elder: 'scholar',
    scholar: 'scholar',
    fisher: 'fisher',
    guard: 'guard',
    sailor: 'sailor',
    worker: 'worker',
    child: 'child',
    cat: 'cat',
    dog: 'dog',
    innkeeper: 'innkeeper',
    smith: 'smith',
    merchant: 'shopkeeper',
    shop: 'shopkeeper',
    shopkeeper: 'shopkeeper',
    priest: 'priest',
    temple: 'priest',
    shrine: 'priest',
    tavern: 'tavern',
    bard: 'tavern',
    traveler: 'traveler',
    villager: 'traveler',
    npc: 'traveler'
  };

  function ownProp(obj, key) {
    return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
  }

  function npcArtOf(ev) {
    return String((ev && ev.art) || '').toLowerCase();
  }

  function isNpcEvent(ev) {
    var art = npcArtOf(ev);
    return !!(art && ownProp(NPC_STYLES, art));
  }

  function npcStyleFor(ev) {
    var st = String((ev && ev.style) || '').toLowerCase();
    if (st) {
      if (ownProp(NPC_STYLES, st)) return NPC_STYLES[st];
      return st;
    }
    var art = npcArtOf(ev);
    if (art && art !== 'npc' && ownProp(NPC_STYLES, art)) {
      return NPC_STYLES[art];
    }
    var key = String((ev && (ev.name || ev.speaker)) || '').toLowerCase();
    if (key.indexOf('maren') >= 0) return 'maren';
    if (key.indexOf('fisher') >= 0) return 'fisher';
    if (key.indexOf('innkeeper') >= 0) return 'innkeeper';
    if (key.indexOf('smith') >= 0 || key.indexOf('forge') >= 0) return 'smith';
    if (key.indexOf('shop') >= 0 || key.indexOf('trader') >= 0 || key.indexOf('merchant') >= 0) return 'shopkeeper';
    if (key.indexOf('priest') >= 0 || key.indexOf('temple') >= 0 || key.indexOf('shrine') >= 0) return 'priest';
    if (key.indexOf('tavern') >= 0 || key.indexOf('bard') >= 0 || key.indexOf('sailor') >= 0) return 'tavern';
    if (key.indexOf('scholar') >= 0 || key.indexOf('elder') >= 0) return 'scholar';
    if (key.indexOf('guard') >= 0) return 'guard';
    if (key.indexOf('worker') >= 0) return 'worker';
    if (key.indexOf('child') >= 0) return 'child';
    if (key.indexOf('traveler') >= 0 || key.indexOf('patron') >= 0 || key.indexOf('customer') >= 0 || key.indexOf('rumor') >= 0) return 'traveler';
    return 'traveler';
  }

  function motionOf(ev) {
    var m = ev && ev.motion;
    if (typeof m === 'string') return { kind: m };
    return (m && typeof m === 'object') ? m : null;
  }

  function npcPosition(ev, t, phase) {
    var bx = (Number(ev && ev.x) + 0.5) * TS;
    var by = (Number(ev && ev.y) + 0.5) * TS;
    if (!isFinite(bx)) bx = 0;
    if (!isFinite(by)) by = 0;
    var m = motionOf(ev);
    var kind = m && m.kind ? String(m.kind).toLowerCase() : '';
    if (kind === 'wander') {
      var r = Number(m.radius);
      if (!isFinite(r) || r < 0) r = 2;
      var amp = r * TS * 0.48;
      var sp = 0.55 + (phase % 1) * 0.2;
      return {
        x: bx + Math.sin(t * sp + phase) * amp,
        y: by + Math.cos(t * sp * 0.73 + phase * 1.7) * amp * 0.6,
        pose: 'walk'
      };
    }
    if (kind === 'patrol') {
      var pts = [{ x: bx, y: by }];
      if (Array.isArray(m.points)) {
        for (var i = 0; i < m.points.length; i++) {
          var pt = m.points[i];
          if (!pt) continue;
          var pxv = Number(pt.x), pyv = Number(pt.y);
          if (!isFinite(pxv) || !isFinite(pyv)) continue;
          var cx = (pxv + 0.5) * TS, cy = (pyv + 0.5) * TS;
          var last = pts[pts.length - 1];
          if (Math.abs(last.x - cx) > 0.01 || Math.abs(last.y - cy) > 0.01) pts.push({ x: cx, y: cy });
        }
      }
      if (pts.length > 1) {
        var total = 0, lens = [];
        for (var s = 0; s < pts.length - 1; s++) {
          var lx = pts[s + 1].x - pts[s].x, ly = pts[s + 1].y - pts[s].y;
          var len = Math.sqrt(lx * lx + ly * ly);
          lens.push(len);
          total += len;
        }
        if (total > 0.001) {
          var dist = (t * 28 + phase * 37) % (total * 2);
          if (dist < 0) dist = -dist;
          if (dist > total) dist = total * 2 - dist;
          for (var k = 0; k < lens.length; k++) {
            if (dist <= lens[k] || k === lens.length - 1) {
              var u = lens[k] > 0 ? dist / lens[k] : 0;
              if (u > 1) u = 1;
              return {
                x: pts[k].x + (pts[k + 1].x - pts[k].x) * u,
                y: pts[k].y + (pts[k + 1].y - pts[k].y) * u,
                pose: 'walk'
              };
            }
            dist -= lens[k];
          }
        }
      }
      return { x: bx, y: by, pose: 'walk' };
    }
    if (kind === 'seated' || kind === 'working') return { x: bx, y: by, pose: kind };
    return { x: bx, y: by, pose: 'idle' };
  }

  function buildingDoorTile(b) {
    var dx = Number(b && b.doorX);
    var dy = Number(b && b.doorY);
    if (!isFinite(dx)) {
      var bx = Number(b && b.x);
      var ox = b && b.door ? Number(b.door.x) : 0;
      dx = (isFinite(bx) ? bx : 0) + (isFinite(ox) ? ox : 0);
    }
    if (!isFinite(dy)) {
      var by = Number(b && b.y);
      var oy = b && b.door ? Number(b.door.y) : 0;
      dy = (isFinite(by) ? by : 0) + (isFinite(oy) ? oy : 0);
    }
    return { x: dx, y: dy };
  }

  function buildingVariant(b, ordinal) {
    var art = String((b && b.art) || '').toLowerCase();
    var style = String((b && b.style) || '').toLowerCase();
    if (art === 'gate' || style === 'gate') return 'gate';
    if (art === 'store' || art === 'shop' ||
        style === 'store' || style === 'shop' || style === 'warehouse' || style === 'smith' || style === 'stall') return 'right';
    if (art === 'inn' || art === 'house' || style === 'inn' || style === 'elder') return 'left';
    return (ordinal % 2 === 0) ? 'left' : 'right';
  }

  function enrichBuilding(b, map) {
    if (!b || typeof b !== 'object') return b;
    var out = {};
    var k;
    for (k in b) if (ownProp(b, k)) out[k] = b[k];
    var raw = null, tpl = null;
    if (map && Array.isArray(map.buildings)) {
      for (var i = 0; i < map.buildings.length; i++) {
        var rb = map.buildings[i];
        if (rb && rb.id === b.id) { raw = rb; break; }
      }
    }
    if (raw) {
      if (raw.template && typeof raw.template === 'object') tpl = raw.template;
      else if (typeof raw.template === 'string' && map && map.templates && ownProp(map.templates, raw.template)) tpl = map.templates[raw.template];
    }
    if (!tpl && map && map.templates && typeof b.template === 'string' && ownProp(map.templates, b.template)) tpl = map.templates[b.template];
    var keys = ['style', 'roof', 'walls', 'sign', 'art'];
    if (raw) {
      for (k = 0; k < keys.length; k++) {
        var rk = keys[k];
        if ((out[rk] === undefined || out[rk] === null || out[rk] === '') && raw[rk] !== undefined && raw[rk] !== null) out[rk] = raw[rk];
      }
    }
    if (tpl) {
      for (k = 0; k < keys.length; k++) {
        var tk = keys[k];
        if ((out[tk] === undefined || out[tk] === null || out[tk] === '') && tpl[tk] !== undefined && tpl[tk] !== null) out[tk] = tpl[tk];
      }
    }
    return out;
  }

  function settlementArtOf() {
    var root = (typeof window !== 'undefined' && window) ? window
      : (typeof globalThis !== 'undefined' ? globalThis : null);
    return (root && root.SettlementArt && typeof root.SettlementArt === 'object') ? root.SettlementArt : null;
  }

  function trySettlementBuilding(ctx, b, doorX, doorY, t, lit) {
    var SA = settlementArtOf();
    if (!SA || typeof SA.building !== 'function') return false;
    try { return !!SA.building(ctx, b, doorX, doorY, t, lit); }
    catch (err) { return false; }
  }

  function trySettlementProp(ctx, ev, x, y, t, lit) {
    var SA = settlementArtOf();
    if (!SA || typeof SA.prop !== 'function') return false;
    try { return !!SA.prop(ctx, ev, x, y, t, lit); }
    catch (err) { return false; }
  }

  function trySettlementNpc(ctx, ev, x, y, t, lit) {
    var SA = settlementArtOf();
    if (!SA || typeof SA.npc !== 'function') return false;
    try { return !!SA.npc(ctx, ev, x, y, t, lit); }
    catch (err) { return false; }
  }

  function drawVillageBuilding(ctx, b, t, lit, variant) {
    var door = buildingDoorTile(b);
    var doorX = door.x * TS, doorY = door.y * TS;
    var ax, ay;
    if (variant === 'gate') {
      ax = doorX - 48; ay = doorY - 80;
      ctx.drawImage(GATE[lit ? 1 : 0], ax, ay);
      if (lit) {
        P(ctx, ax + 55, ay + 66, 2, 2, '#fff3b5');
        P(ctx, ax + 32, ay + 63, 2, 2, '#ffe884');
        P(ctx, ax + 73, ay + 63, 2, 2, '#ffe884');
      }
    } else if (variant === 'right') {
      ax = doorX - 48; ay = doorY - 88;
      ctx.drawImage(HOUSE_R[lit ? 1 : 0], ax, ay);
      if (lit) {
        P(ctx, ax + 43, ay + 82, 3, 2, '#ffe06a'); P(ctx, ax + 42, ay + 80, 5, 1, '#ffd05a'); P(ctx, ax + 44, ay + 84, 1, 1, '#fff3b5');
      }
      drawSmoke(ctx, ax + 83, ay + 25, t);
    } else {
      ax = doorX - 48; ay = doorY - 78;
      ctx.drawImage(HOUSE_L[lit ? 1 : 0], ax, ay);
      if (lit) {
        P(ctx, ax + 70, ay + 78, 2, 2, '#ffe06a'); P(ctx, ax + 69, ay + 76, 4, 1, '#ffd05a'); P(ctx, ax + 71, ay + 80, 1, 1, '#fff3b5');
      }
      drawSmoke(ctx, ax + 83, ay + 2, t);
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Event prop, NPC and landmark fallbacks                             */
  /* ------------------------------------------------------------------ */
  function drawFountainProp(g, cx, baseY, t, lit) {
    P(g, cx - 15, baseY - 3, 30, 4, '#1e2738');
    P(g, cx - 13, baseY - 12, 26, 10, '#39465c');
    P(g, cx - 12, baseY - 12, 24, 3, '#b4bfca');
    P(g, cx - 12, baseY - 9, 3, 7, '#8e9aa8');
    P(g, cx + 9, baseY - 9, 3, 7, '#566378');
    P(g, cx - 9, baseY - 10, 18, 5, lit ? '#3d9fc4' : '#2c85b5');
    P(g, cx - 7, baseY - 10, 8, 1, lit ? '#9bf0e4' : '#57b6cf');
    P(g, cx - 2, baseY - 21, 4, 11, '#8e9aa8');
    P(g, cx - 1, baseY - 20, 2, 10, '#c9d4dc');
    P(g, cx - 5, baseY - 23, 10, 3, '#8e9aa8');
    P(g, cx - 4, baseY - 24, 8, 2, '#d5dee5');
    for (var i = 0; i < 6; i++) {
      var ph = (t * 0.9 + i / 6) % 1;
      var dx = Math.round(Math.sin(i * 2.4 + t * 1.4) * (4 + ph * 6));
      var dy = Math.round(ph * 10);
      P(g, cx + dx, baseY - 22 + dy, 1, 2, lit ? '#9bf0e4' : '#7fd4e4');
      if (i % 2 === 0) P(g, cx - dx, baseY - 18 + (dy >> 1), 1, 1, '#e6fbff');
    }
    if (lit) {
      P(g, cx - 8, baseY - 9, 2, 1, '#fff8d0');
      P(g, cx + 4 + Math.floor((t * 4) % 4), baseY - 9, 2, 1, '#ffe884');
    }
  }

  function drawPropArt(g, prop, x, y, t, lit, ev, boatOffX) {
    /* x,y = tile top-left pixels, ctx already camera-translated */
    var p = String(prop || '').toLowerCase();
    x = Math.round(x); y = Math.round(y);
    var r = hash(x, y, 911);
    function q(lx, ly, w, h, c) { P(g, x + lx, y + ly, w, h, c); }
    var O = '#161a2c', W = '#6a4029', WL = '#a2683d', WH = '#dba469', WD = '#3a2118';
    var ST = '#8e9aa8', STL = '#b4bfca', STD = '#566378';
    var MET = '#8d9bb0', METL = '#dbe4ec', METD = '#3a465c';
    var fire1 = '#ff9a3b', fire2 = '#ffe06a', fire3 = '#fff3b5';
    var flick = Math.floor((t * 8 + x * 0.13 + y * 0.07) % 3);
    if (flick < 0) flick += 3;

    if (p === 'table') {
      q(-2, 6, 20, 3, O); q(-1, 6, 18, 2, W); q(-1, 6, 18, 1, WH);
      q(0, 9, 2, 6, WD); q(14, 9, 2, 6, WD); q(-2, 14, 4, 2, WD); q(12, 14, 4, 2, WD);
      q(3, 4, 3, 2, '#e8dcc0'); q(4, 3, 1, 1, '#d9b25c');
    } else if (p === 'chair') {
      q(4, 2, 2, 9, O); q(5, 3, 1, 8, W); q(3, 8, 10, 2, O); q(4, 8, 8, 1, WL);
      q(11, 5, 2, 10, WD); q(4, 10, 2, 5, WD); q(5, 10, 1, 4, W); q(12, 10, 1, 5, W);
    } else if (p === 'wardrobe') {
      q(0, -6, 16, 22, O); q(1, -5, 14, 20, W); q(1, -5, 14, 1, WH);
      q(8, -5, 1, 20, WD); q(2, -4, 5, 18, WL); q(10, -4, 4, 18, '#8a5533');
      q(2, -4, 1, 18, WH); q(5, -2, 1, 4, '#d9b25c'); q(10, -2, 1, 4, '#d9b25c');
      q(-1, -8, 18, 2, WD); q(-1, -8, 18, 1, WH);
    } else if (p === 'shelf') {
      q(1, 0, 14, 15, O); q(2, 1, 12, 13, '#3a2a22');
      q(2, 5, 12, 1, WL); q(2, 10, 12, 1, WL); q(2, 1, 12, 1, W);
      q(3, 2, 2, 3, '#2f8088'); q(6, 3, 2, 2, '#d9b25c'); q(9, 2, 3, 3, '#b04a4a');
      q(3, 7, 3, 3, '#6a9a4a'); q(8, 6, 2, 4, '#d9d0b4'); q(11, 7, 2, 3, '#5b8ac4');
      q(4, 11, 4, 3, '#c98b55'); q(10, 11, 3, 3, '#8a5a3c');
    } else if (p === 'bottle') {
      q(5, 7, 2, 7, '#2f8088'); q(5, 5, 2, 1, '#7fd4c4'); q(5, 6, 2, 1, '#3fa6a0');
      q(9, 9, 2, 5, '#b04a4a'); q(9, 8, 2, 1, '#ff8f7a'); q(12, 10, 2, 4, '#6a9a4a'); q(12, 9, 2, 1, '#b8dc9a');
      q(4, 14, 11, 2, O); q(5, 14, 9, 1, WL);
    } else if (p === 'forge') {
      q(0, 2, 16, 14, O); q(1, 3, 14, 12, STD);
      q(1, 5, 14, 1, '#3f4a62'); q(3, 9, 10, 1, '#3f4a62');
      q(2, -3, 6, 7, '#4a566e'); q(3, -2, 4, 6, '#7a8799');
      q(4, 8, 8, 6, '#241512');
      q(5, 9 + (flick === 0 ? 1 : 0), 6, 4, fire1);
      q(6, 10, 4, 2, fire2); q(7, 11, 2, 1, fire3);
      if (lit) { q(3, 5, 2, 1, '#ffe884'); q(11, 6, 2, 1, '#ffd05a'); q(6, 1, 4, 1, '#ffd05a'); }
    } else if (p === 'anvil') {
      q(3, 12, 10, 4, O); q(4, 12, 8, 3, W); q(4, 12, 8, 1, WH);
      q(1, 6, 14, 3, O); q(2, 6, 11, 2, METD);
      q(3, 5, 9, 2, MET); q(2, 5, 2, 2, METL); q(0, 6, 2, 2, METD);
      q(7, 8, 2, 4, METD); q(6, 11, 4, 1, MET);
      q(4, 5, 4, 1, METL);
    } else if (p === 'pew') {
      q(0, 7, 16, 3, O); q(1, 7, 14, 2, W); q(1, 7, 14, 1, WH);
      q(0, 2, 16, 3, O); q(1, 2, 14, 2, W); q(1, 2, 14, 1, WL);
      q(1, 4, 2, 11, WD); q(13, 4, 2, 11, WD); q(1, 13, 2, 2, W); q(13, 13, 2, 2, W);
      q(7, 3, 2, 5, W);
    } else if (p === 'altar') {
      q(0, 8, 16, 8, O); q(1, 9, 14, 6, ST); q(1, 9, 3, 6, STL); q(13, 9, 2, 6, STD);
      q(0, 6, 16, 3, O); q(1, 6, 14, 2, STL); q(1, 6, 14, 1, '#eef4f7');
      q(4, 6, 8, 9, '#efe5c8'); q(4, 6, 2, 9, '#fff8e0'); q(10, 6, 2, 9, '#c9b58a');
      q(6, 9, 4, 2, '#d9b25c');
      if (p === 'altar') {
        q(5, 2, 2, 4, '#f4ecd0'); q(5, 1, 2, 1, lit ? '#ffe06a' : '#ffb13b');
        q(9, 3, 2, 3, '#f4ecd0'); q(9, 2, 2, 1, lit ? '#fff3b5' : '#ffd05a');
        if (lit) { q(7, 13, 2, 2, '#9ff4ff'); q(3, 3, 2, 2, '#ffe884'); q(12, 2, 2, 2, '#ffe884'); }
      }
    } else if (p === 'candle') {
      q(6, 10, 4, 5, '#8a6a3a'); q(7, 6, 2, 5, '#f4ecd0'); q(7, 6, 1, 4, '#ffffff');
      q(7, 3, 2, 3, lit ? '#ffe06a' : '#ffb13b'); q(7, 2, 1, 2, lit ? '#fff8d0' : '#fff3b5');
      if (flick === 0) q(8, 2, 1, 1, '#ffffff');
      q(5, 14, 6, 2, O); q(6, 14, 4, 1, WL);
      if (lit) { q(5, 5, 1, 1, '#fff3b5'); q(10, 7, 1, 1, '#ffe884'); }
    } else if (p === 'lamp') {
      drawLamp(g, x + 8, y + 16, t, lit);
    } else if (p === 'barrel') {
      g.drawImage(lit ? BARREL_LIT : BARREL, x + 2, y + 2);
    } else if (p === 'crate') {
      g.drawImage(lit ? CRATE_LIT : CRATE, x + 1, y + 1);
    } else if (p === 'plant') {
      q(5, 11, 7, 5, O); q(6, 11, 5, 4, '#b06a44'); q(6, 11, 5, 1, '#d99c5c');
      q(4, 4, 7, 7, O); q(5, 5, 5, 5, '#2f8a52'); q(6, 3, 4, 5, '#3f9c56');
      q(5, 5, 2, 2, '#7fd486'); q(9, 7, 2, 2, '#57b96a'); q(4, 8, 2, 2, '#1f6b4a');
      if (r > 0.55) { q(7, 2, 2, 2, '#ff7a9c'); q(7, 2, 1, 1, '#ffd0dc'); }
    } else if (p === 'painting') {
      q(2, 0, 12, 15, O); q(3, 1, 10, 13, '#d9b25c'); q(4, 2, 8, 11, '#e8dcc0');
      q(4, 3, 8, 6, '#5a9cc2'); q(5, 4, 2, 2, '#fff3d4'); q(4, 8, 8, 3, '#3f9c56');
      q(6, 9, 2, 2, '#2f7a52'); q(10, 10, 2, 2, '#e2b66b'); q(4, 11, 8, 2, '#a2683d');
      q(2, 15, 12, 1, WD);
    } else if (p === 'book') {
      q(2, 10, 12, 4, O); q(3, 10, 10, 3, '#8c3a35'); q(3, 10, 10, 1, '#e8dcc0'); q(3, 12, 10, 1, '#fff3d4');
      q(4, 7, 10, 3, O); q(5, 7, 8, 2, '#2f6f9e'); q(5, 7, 8, 1, '#dbe4ec');
      q(3, 11, 1, 2, '#d9b25c');
      if (r > 0.4) { q(5, 4, 8, 3, O); q(6, 4, 6, 2, '#5b8a4a'); q(6, 4, 6, 1, '#b8dc9a'); }
    } else if (p === 'fireplace') {
      q(0, -3, 16, 19, O); q(1, -2, 14, 17, STD); q(2, -1, 12, 2, ST); q(2, 2, 3, 6, '#6a778a'); q(11, 2, 2, 6, '#3f4a62');
      q(0, -4, 16, 3, O); q(1, -4, 14, 2, W); q(1, -4, 14, 1, WH);
      q(4, 4, 8, 10, '#1c1412'); q(4, 12, 8, 2, WD);
      q(5, 8 + (flick === 0 ? 1 : 0), 6, 5, fire1);
      q(6, 9, 4, 3, fire2); q(7, 10 + (flick === 1 ? 1 : 0), 2, 2, fire3);
      if (lit) { q(2, 1, 2, 1, '#ffe884'); q(12, 1, 2, 1, '#ffd05a'); q(5, -6, 2, 2, '#ffd05a'); }
    } else if (p === 'partition') {
      q(0, -1, 16, 17, O); q(1, 0, 14, 15, W); q(1, 0, 14, 1, WH);
      for (var pv = 3; pv < 14; pv += 3) q(2, pv, 12, 1, WD);
      q(7, 0, 1, 15, WD); q(1, 14, 14, 2, WD); q(2, 1, 2, 12, WL);
      if (r > 0.5) q(4, 4, 3, 7, '#8a5a36');
    } else if (p === 'stairup') {
      q(0, 1, 16, 15, O); q(1, 2, 14, 13, STD);
      q(2, 12, 12, 3, ST); q(3, 9, 10, 3, '#9aa7b6'); q(4, 6, 8, 3, STL); q(5, 3, 6, 3, '#d5dee5');
      q(1, 2, 2, 13, W); q(13, 2, 2, 13, WD);
      q(2, 3, 2, 2, '#d9b25c');
    } else if (p === 'stairdown') {
      q(0, 1, 16, 15, O); q(2, 2, 12, 13, '#0c1422');
      q(2, 3, 12, 2, '#33415a'); q(3, 6, 10, 2, '#26324a'); q(4, 9, 8, 2, '#1a2438'); q(5, 12, 6, 2, '#101826');
      q(1, 2, 2, 13, W); q(13, 2, 2, 13, WD);
      q(7, 5, 2, 2, '#9ff4ff'); q(7, 8, 2, 2, '#7fd4e4');
    } else if (p === 'net') {
      q(2, 3, 2, 13, O); q(3, 3, 1, 12, W); q(12, 3, 2, 13, O); q(13, 3, 1, 12, WL);
      for (var ny = 5; ny <= 13; ny += 3) {
        P(g, x + 3, y + ny, 11, 1, lit ? '#fff0c4' : '#e9d3a0');
        linePx(g, x + 4, y + ny, x + 8, y + ny + 3, lit ? '#d7b77f' : '#b99464');
      }
      linePx(g, x + 4, y + 5, x + 13, y + 13, '#d7b77f');
      linePx(g, x + 13, y + 5, x + 4, y + 12, '#b99464');
      q(5, 6, 2, 2, '#ff7a9c'); q(9, 9, 2, 2, '#57b6cf'); q(4, 12, 2, 2, '#ffe06a');
    } else if (p === 'cart') {
      q(0, 5, 16, 6, O); q(1, 5, 14, 5, W); q(1, 5, 14, 1, WH); q(1, 9, 14, 1, WD);
      q(-3, 6, 4, 2, WD); q(-4, 8, 5, 1, W);
      discPx(g, x + 4, y + 13, 3, O); discPx(g, x + 4, y + 13, 2, '#c9a46a'); P(g, x + 4, y + 13, 1, 1, WD);
      discPx(g, x + 12, y + 13, 3, O); discPx(g, x + 12, y + 13, 2, '#c9a46a'); P(g, x + 12, y + 13, 1, 1, WD);
      q(4, 2, 4, 4, '#d9b25c'); q(9, 3, 4, 3, '#6a9a4a');
    } else if (p === 'stall') {
      var awn = r < 0.5 ? ['#c44a32', '#f0e0c0'] : (r < 0.78 ? ['#2f8088', '#f0e0c0'] : ['#5b8a4a', '#f0e0c0']);
      q(0, -1, 16, 5, O);
      for (var sx0 = 0; sx0 < 4; sx0++) q(1 + sx0 * 4, 0, 3, 3, sx0 % 2 === 0 ? awn[0] : awn[1]);
      q(1, 4, 2, 12, W); q(13, 4, 2, 12, WD); q(3, 8, 10, 3, O); q(3, 8, 10, 2, WL); q(3, 8, 10, 1, WH);
      q(4, 6, 2, 2, '#ff7a9c'); q(7, 6, 2, 2, '#ffe06a'); q(10, 6, 2, 2, '#6a9a4a');
      q(4, 11, 2, 4, '#d9b25c'); q(8, 11, 3, 4, '#8a5a3c'); q(12, 12, 2, 3, '#b06a44');
    } else if (p === 'boat') {
      drawBoat(g, t, lit, x + 8 + (Number(boatOffX) || 0), y + 13);
    } else if (p === 'fence') {
      q(0, 6, 16, 2, O); q(0, 6, 16, 1, W); q(0, 10, 16, 2, O); q(0, 10, 16, 1, WL);
      q(2, 3, 2, 12, O); q(3, 3, 1, 11, W); q(12, 3, 2, 12, O); q(13, 3, 1, 11, WL);
      P(g, x + 3, y + 6, 10, 1, '#8a5a36');
    } else if (p === 'well') {
      drawWell(g, x + 8, y + 16, t, lit);
    } else if (p === 'fountain') {
      drawFountainProp(g, x + 8, y + 16, t, lit);
    } else if (p === 'flower') {
      var flist = lit ? SPR_LIT.flowers : SPR.flowers;
      var fspr = flist[Math.floor(r * flist.length) % flist.length];
      g.drawImage(fspr, x + 1, y + 5);
    } else if (p === 'tree') {
      var kinds = ['pineT', 'pineS', 'broad'];
      var kind = kinds[Math.floor(r * 3) % 3];
      var listT = lit ? SPR_LIT[kind] : SPR[kind];
      var tspr = listT[Math.floor(hash(x, y, 912) * listT.length) % listT.length];
      g.drawImage(tspr, x + 8 - (tspr.width >> 1), y + 16 - tspr.height);
    } else if (p === 'bush') {
      var blist = lit ? SPR_LIT.bush : SPR.bush;
      var bspr = blist[Math.floor(r * blist.length) % blist.length];
      g.drawImage(bspr, x + 8 - (bspr.width >> 1), y + 1);
    } else if (p === 'rock') {
      q(1, 9, 14, 6, O); q(2, 8, 12, 6, '#48566c'); q(3, 6, 10, 4, '#6f8094');
      q(4, 5, 7, 2, '#8e9aa8'); q(5, 5, 3, 1, '#c4cfd8'); q(9, 9, 4, 3, '#39465c');
      q(3, 14, 10, 1, '#1d2638');
    } else if (p === 'post') {
      q(6, 2, 4, 14, O); q(7, 2, 2, 13, W); q(7, 3, 1, 10, WL);
      q(5, 1, 6, 2, O); q(6, 1, 4, 1, WH); q(6, 8, 4, 1, '#d7b77f');
    } else if (p === 'laundry') {
      q(1, 2, 2, 14, O); q(2, 2, 1, 13, W); q(13, 2, 2, 14, O); q(14, 2, 1, 13, WL);
      P(g, x + 3, y + 4, 11, 1, '#d7b77f');
      var sway = Math.round(Math.sin(t * 2 + x) * 0.6);
      q(4 + sway, 5, 3, 5, '#f4ecd0'); q(4 + sway, 5, 3, 1, '#d8343e');
      q(8, 5, 3, 6, '#5b8ac4'); q(8, 5, 3, 1, '#ffffff');
      q(11 + sway, 5, 2, 4, '#e2a0b4');
    } else if (p === 'garden') {
      q(0, 4, 16, 11, O); q(1, 4, 14, 10, '#6a4a30'); q(1, 4, 14, 1, '#8a6444');
      for (var gr = 1; gr < 14; gr += 4) {
        P(g, x + 1, y + 4 + gr, 14, 1, '#4a3322');
        for (var gc = 2; gc < 13; gc += 4) {
          P(g, x + gc, y + 3 + gr, 1, 2, '#3f9c56');
          P(g, x + gc + 1, y + 2 + gr, 1, 1, '#7fd486');
        }
      }
    } else if (p === 'sack') {
      q(3, 7, 10, 9, O); q(4, 8, 8, 7, '#c9a46a'); q(5, 8, 2, 6, '#e0c08c');
      q(6, 5, 4, 3, '#8a6a3a'); q(5, 3, 6, 2, '#b89358'); q(5, 3, 6, 1, '#d9b97a');
      q(4, 14, 8, 1, '#8a6a3a'); q(8, 10, 2, 2, '#a9854f');
    } else if (p === 'counter') {
      q(0, 4, 16, 4, O); q(1, 4, 14, 3, W); q(1, 4, 14, 1, WH); q(1, 7, 14, 2, WD);
      q(1, 9, 2, 7, W); q(13, 9, 2, 7, WD); q(4, 9, 8, 4, '#7a4c2e'); q(4, 9, 8, 1, WL);
    } else if (p === 'bed') {
      q(0, 5, 16, 10, O); q(1, 6, 14, 8, '#8a5a3c'); q(4, 6, 11, 4, '#b04a4a'); q(5, 6, 9, 1, '#d96a62');
      q(2, 5, 4, 4, '#f4ecd0'); q(2, 5, 4, 1, '#ffffff'); q(1, 13, 2, 2, WD); q(13, 13, 2, 2, WD);
    } else if (p === 'crystal') {
      q(4, 12, 8, 4, O); q(5, 12, 6, 3, ST); q(5, 12, 6, 1, STL);
      q(6, 2, 4, 10, '#2d7f9a'); q(7, 1, 2, 2, '#9ff4ff'); q(7, 3, 2, 8, '#5fd6ea');
      q(7, 4, 1, 5, lit ? '#fff8d0' : '#e6ffff'); q(5, 6, 2, 3, '#3a9fbd'); q(9, 6, 2, 3, '#3a9fbd');
      if (lit) { q(5, 1, 1, 1, '#fff3b5'); q(11, 4, 1, 1, '#ffe884'); q(3, 8, 1, 1, '#ffd05a'); }
    } else if (p === 'switch' || p === 'drain' || p === 'lever') {
      q(3, 11, 10, 4, O); q(4, 11, 8, 3, STD); q(4, 11, 8, 1, ST);
      q(7, 5, 2, 7, METD); q(7, 4, 2, 2, '#d9b25c'); q(6, 3, 4, 2, MET);
      if (lit) q(9, 3, 1, 1, '#9ff4ff');
    } else if (p === 'chest') {
      q(1, 5, 14, 10, O); q(2, 6, 12, 8, W); q(2, 6, 12, 1, WH);
      q(1, 9, 14, 2, '#d9b25c'); q(7, 8, 2, 4, '#d9b25c'); q(7, 9, 1, 2, '#4a2c1a');
      q(2, 11, 3, 2, WL); q(11, 11, 3, 2, '#8a5533');
      if (lit) q(7, 9, 1, 1, '#fff8d0');
    } else if (p === 'door') {
      q(2, 1, 12, 15, O); q(3, 2, 10, 13, W); q(4, 3, 4, 11, WL); q(8, 3, 4, 11, '#7a4c2e');
      q(7, 2, 2, 13, WD); q(10, 8, 1, 2, '#ffd05a');
    } else if (p === 'skiff') {
      drawSkiff(g, t, lit, x + 8 + (Number(boatOffX) || 0), y + 13);
    } else {
      /* register/notice board for unknown props so every event is visible */
      q(2, 4, 12, 11, O); q(3, 5, 10, 9, '#c98b55'); q(4, 6, 8, 1, '#f0e0c0');
      q(4, 8, 8, 1, '#8a5a3c'); q(4, 10, 6, 1, '#8a5a3c'); q(4, 12, 4, 1, '#d8343e');
      q(3, 14, 2, 2, WD); q(11, 14, 2, 2, WD);
    }
  }

  function drawSpecialEvent(g, ev, tileX, tileY, t, lit, boatOffX) {
    var art = String((ev && ev.art) || '').toLowerCase();
    var cx = tileX + 8, base = tileY + 16;
    if (art === 'sign' || art === 'notice') { drawNotice(g, cx, tileY + 17, t, lit); return; }
    if (art === 'well') { drawWell(g, cx, base, t, lit); return; }
    if (art === 'lamp') { drawLamp(g, cx, base, t, lit); return; }
    if (art === 'fountain') { drawFountainProp(g, cx, base, t, lit); return; }
    if (art === 'boat' || art === 'skiff') { drawPropArt(g, art, tileX, tileY, t, lit, ev, boatOffX); return; }
    if (art === 'pier') { drawBollard(g, cx, base - 2, t, lit); return; }
    if (art === 'forest') { drawPropArt(g, 'tree', tileX, tileY, t, lit, ev); return; }
    if (art === 'shrine') { drawPropArt(g, 'altar', tileX, tileY, t, lit, ev); return; }
    if (art === 'pet') { drawVillager(g, cx, base - 2, 'cat', 0, t, 'idle'); return; }
    if (art === 'offering') {
      P(g, cx - 5, base - 4, 10, 4, '#39465c'); P(g, cx - 4, base - 4, 8, 1, '#b4bfca');
      var pulse = 0.5 + 0.5 * Math.sin(t * 3.2);
      discPx(g, cx, base - 10, 4, '#2d7f9a'); discPx(g, cx, base - 10, 3, pulse > 0.5 ? '#9ff4ff' : '#5fd6ea');
      P(g, cx - 1, base - 11, 2, 2, '#e6ffff');
      return;
    }
    if (art === 'rock') { drawPropArt(g, 'rock', tileX, tileY, t, lit, ev); return; }
    if (art === 'chest') { drawPropArt(g, 'chest', tileX, tileY, t, lit, ev); return; }
    if (art === 'bed') { drawPropArt(g, 'bed', tileX, tileY, t, lit, ev); return; }
    if (art === 'counter') { drawPropArt(g, 'counter', tileX, tileY, t, lit, ev); return; }
    if (art === 'crystal') { drawPropArt(g, 'crystal', tileX, tileY, t, lit, ev); return; }
    if (art === 'switch' || art === 'drain') { drawPropArt(g, 'switch', tileX, tileY, t, lit, ev); return; }
    if (art === 'stairsup' || art === 'stairs') { drawPropArt(g, 'stairUp', tileX, tileY, t, lit, ev); return; }
    if (art === 'stairsdown') { drawPropArt(g, 'stairDown', tileX, tileY, t, lit, ev); return; }
    if (art === 'door') { drawPropArt(g, 'door', tileX, tileY, t, lit, ev); return; }
    if (art === 'altar') { drawPropArt(g, 'altar', tileX, tileY, t, lit, ev); return; }
    if (art === 'fight') {
      P(g, cx - 7, base - 3, 14, 3, '#39181e'); P(g, cx - 6, base - 4, 12, 2, '#c9b28a');
      linePx(g, cx - 5, base - 16, cx + 4, base - 6, '#dbe4ec');
      linePx(g, cx + 5, base - 16, cx - 4, base - 6, '#dbe4ec');
      P(g, cx - 6, base - 16, 4, 2, '#ffd05a'); P(g, cx + 3, base - 16, 4, 2, '#ffd05a');
      if (lit) P(g, cx - 1, base - 12, 2, 2, '#fff3b5');
      return;
    }
    if (art === 'tower') {
      P(g, cx - 8, base - 22, 16, 22, '#1b2740'); P(g, cx - 6, base - 20, 12, 20, '#4c5d78');
      P(g, cx - 6, base - 20, 3, 20, '#8ea0b6'); P(g, cx + 4, base - 20, 2, 20, '#2e3b54');
      P(g, cx - 8, base - 26, 16, 5, '#26324a'); P(g, cx - 5, base - 2, 10, 2, '#141d30');
      P(g, cx - 2, base - 14, 4, 6, lit ? '#ffe884' : '#29476a');
      return;
    }
    if (art === 'gate') { drawPropArt(g, 'fence', tileX, tileY, t, lit, ev); return; }
    if (art === 'cottage' || art === 'house' || art === 'store' || art === 'shop' || art === 'inn' || art === 'temple' || art === 'town' || art === 'beach' || art === 'bridge' || art === 'ending' || art === 'maren' || art === 'elder' || art === 'fisher' || art === 'villager' || art === 'merchant' || art === 'innkeeper' || art === 'temple' || art === 'smith') {
      drawPropArt(g, 'post', tileX, tileY, t, lit, ev);
      return;
    }
    drawPropArt(g, 'crate', tileX, tileY, t, lit, ev);
  }

  function drawDecorationTree(g, kind, variant, tx, ty, t, lit, jitterX, baseOffset) {
    var list = lit ? SPR_LIT[kind] : SPR[kind];
    if (!list || !list.length) return;
    var spr = list[((variant % list.length) + list.length) % list.length];
    var bx = tx * TS + 8 + jitterX;
    var by = (ty + 1) * TS + baseOffset;
    g.drawImage(spr, Math.round(bx - (spr.width >> 1)), Math.round(by - spr.height));
  }

  function decorateTile(y, fn, list) {
    list.push({ y: y, draw: fn });
  }

  function pushTreeDecoration(list, tx, ty, v, lit, jitter) {
    var kinds = ['pineT', 'pineS', 'broad'];
    var kind = kinds[((Math.floor(v * 3) % 3) + 3) % 3];
    var variant = Math.floor(hash(tx, ty, 707) * 4);
    decorateTile((ty + 1) * TS, function (gc, tt, ll) {
      drawDecorationTree(gc, kind, variant, tx, ty, tt, ll, jitter, 0);
    }, list);
  }

  function pushBushDecoration(list, tx, ty, v, lit) {
    var bx = tx * TS + 8 + Math.round((hash(tx, ty, 708) - 0.5) * 5);
    var by = (ty + 1) * TS - 1;
    var variant = Math.floor(hash(tx, ty, 709) * 4);
    decorateTile(by, function (gc, tt, ll) {
      var listB = ll ? SPR_LIT.bush : SPR.bush;
      var spr = listB[((variant % listB.length) + listB.length) % listB.length];
      gc.drawImage(spr, Math.round(bx - (spr.width >> 1)), Math.round(by - spr.height));
    }, list);
  }

  function pushFlowerDecoration(list, tx, ty, v, lit) {
    var fx = tx * TS + 5 + Math.round(hash(tx, ty, 710) * 6);
    var fy = (ty + 1) * TS - 1;
    var variant = Math.floor(hash(tx, ty, 711) * 6);
    decorateTile(fy, function (gc, tt, ll) {
      var listF = ll ? SPR_LIT.flowers : SPR.flowers;
      var spr = listF[((variant % listF.length) + listF.length) % listF.length];
      gc.drawImage(spr, Math.round(fx - 7), Math.round(fy - 10));
      if (ll && (tx + ty) % 3 === 0) P(gc, fx - 2, fy - 8, 1, 1, '#fff7c4');
    }, list);
  }

  function buildDecorations(list, tx0, tx1, ty0, ty1, mapW, mapH, reserved, artAt, tileAt) {
    var dtx0 = Math.max(0, tx0 - 2), dtx1 = Math.min(mapW - 1, tx1 + 2);
    var dty0 = Math.max(0, ty0 - 4), dty1 = Math.min(mapH - 1, ty1 + 2);
    for (var ty = dty0; ty <= dty1; ty++) {
      for (var tx = dtx0; tx <= dtx1; tx++) {
        var art = artAt(tx, ty);
        var key = tx + ',' + ty;
        var isRes = !!reserved[key];
        if (art === 'tree') {
          if (!isRes) pushTreeDecoration(list, tx, ty, hash(tx, ty, 705), false, Math.round((hash(tx, ty, 706) - 0.5) * 4));
          continue;
        }
        if (art === 'grass' || art === 'hill' || art === 'flowers') {
          if (!isRes) {
            var tile = tileAt(tx, ty);
            var walk = !!(tile && tile.walk);
            var h1 = hash(tx, ty, 701), h2 = hash(tx, ty, 702), h3 = hash(tx, ty, 703);
            if (!walk) {
              if (h1 < 0.085) pushTreeDecoration(list, tx, ty, h1 * 12, false, Math.round((h2 - 0.5) * 4));
              else if (h2 < 0.055) pushBushDecoration(list, tx, ty, h2, false);
              else if (h3 < 0.085) pushFlowerDecoration(list, tx, ty, h3, false);
            } else if (art === 'grass' && h3 < 0.03) {
              pushFlowerDecoration(list, tx, ty, h3, false);
            }
          }
        }
        if (artIsDock(art)) {
          var leftW = artIsWater(artAt(tx - 1, ty)), rightW = artIsWater(artAt(tx + 1, ty));
          var topW = artIsWater(artAt(tx, ty - 1)), botW = artIsWater(artAt(tx, ty + 1));
          var hb = hash(tx, ty, 711);
          if ((leftW || rightW) && hb < 0.40) {
            var sideLeft = leftW && (!rightW || hb < 0.2);
            var bx = tx * TS + (sideLeft ? 3 : 13);
            var by = ty * TS + 6 + Math.floor(hash(tx, ty, 712) * 8);
            (function (x0, y0) {
              decorateTile(y0, function (gc, tt, ll) { drawBollard(gc, x0, y0, tt, ll); }, list);
            })(bx, by);
          }
          if (botW && hash(tx, ty, 713) < 0.30) {
            (function (x0, y0) {
              decorateTile(y0, function (gc, tt, ll) { drawBollard(gc, x0, y0, tt, ll); }, list);
            })(tx * TS + 8, ty * TS + 14);
          }
          if (topW && hash(tx, ty, 714) < 0.25) {
            (function (x0, y0) {
              decorateTile(y0, function (gc, tt, ll) { drawBollard(gc, x0, y0, tt, ll); }, list);
            })(tx * TS + 8, ty * TS + 11);
          }
          if (!isRes && hash(tx, ty, 715) < 0.05) {
            var isCrate = hash(tx, ty, 716) < 0.55;
            var cx0 = tx * TS + 5 + Math.floor(hash(tx, ty, 717) * 4);
            var cy0 = ty * TS + 16;
            (function (xx, yy, crate, ll0) {
              decorateTile(yy, function (gc, tt, ll) {
                if (crate) gc.drawImage(ll ? CRATE_LIT : CRATE, xx, yy - 14);
                else gc.drawImage(ll ? BARREL_LIT : BARREL, xx, yy - 14);
              }, list);
            })(cx0, cy0, isCrate);
          }
          if (hash(tx, ty, 718) < 0.018) {
            var gx0 = tx * TS + 4 + Math.floor(hash(tx, ty, 719) * 8);
            var gy0 = ty * TS + 14;
            var gl = hash(tx, ty, 720) < 0.5;
            (function (xx, yy, left, phase) {
              decorateTile(yy, function (gc, tt, ll) { drawGull(gc, xx, yy, left, tt + phase); }, list);
            })(gx0, gy0, gl, hash(tx, ty, 721));
          }
        }
        if (artIsWater(art)) {
          var dl = artIsDock(artAt(tx - 1, ty)), dr = artIsDock(artAt(tx + 1, ty));
          var dt = artIsDock(artAt(tx, ty - 1)), db = artIsDock(artAt(tx, ty + 1));
          if ((dl || dr || dt || db) && hash(tx, ty, 731) < 0.26) {
            var pxl = tx * TS + 8 + (dl ? 4 : (dr ? -4 : 0));
            var pyl = ty * TS + 10 + (dt ? 3 : (db ? -3 : 0));
            var phl = 14 + Math.floor(hash(tx, ty, 732) * 7);
            (function (xx, yy, hh) {
              decorateTile(yy, function (gc, tt, ll) { drawPiling(gc, xx, yy, hh, tt, ll); }, list);
            })(pxl, pyl, phl);
          }
          var waterNeighbors = 0;
          for (var wy0 = -1; wy0 <= 1; wy0++) {
            for (var wx0 = -1; wx0 <= 1; wx0++) {
              if (!wx0 && !wy0) continue;
              if (artIsWater(artAt(tx + wx0, ty + wy0))) waterNeighbors++;
            }
          }
          var nearRes = false;
          if (isRes) nearRes = true;
          else {
            for (var nry = -2; nry <= 2 && !nearRes; nry++) {
              for (var nrx = -2; nrx <= 2; nrx++) {
                if (reserved[(tx + nrx) + ',' + (ty + nry)]) { nearRes = true; break; }
              }
            }
          }
          if (!nearRes && (dl || dr || dt || db) && waterNeighbors >= 4 && tx > 1 && tx < mapW - 2 && hash(tx, ty, 741) < 0.022) {
            var boatKind = hash(tx, ty, 742) < 0.48 ? 'boat' : 'skiff';
            var bcx = tx * TS + 8, bwl = ty * TS + 13;
            (function (cx0, wl0, kind0, phase0) {
              decorateTile(wl0, function (gc, tt, ll) {
                if (kind0 === 'boat') drawBoat(gc, tt + phase0, ll, cx0, wl0);
                else drawSkiff(gc, tt + phase0, ll, cx0, wl0);
              }, list);
            })(bcx, bwl, boatKind, hash(tx, ty, 743) * 3);
          } else if (waterNeighbors >= 7 && hash(tx, ty, 751) < 0.0055) {
            var bx1 = tx * TS + 8, by1 = ty * TS + 5;
            var body = hash(tx, ty, 752) < 0.5 ? '#e04a3e' : '#f1dfb2';
            var phase1 = hash(tx, ty, 753) * 3;
            (function (xx, yy, ph0, bd) {
              decorateTile(yy + 8, function (gc, tt, ll) { drawBuoy(gc, xx, yy, tt, ph0, bd, ll); }, list);
            })(bx1, by1, phase1, body);
          } else if (waterNeighbors >= 8 && hash(tx, ty, 761) < 0.0045) {
            var rx1 = tx * TS + 8, ry1 = ty * TS + 10;
            var rw = 20 + Math.floor(hash(tx, ty, 762) * 10);
            var rh = 13 + Math.floor(hash(tx, ty, 763) * 5);
            var rseed = Math.floor(hash(tx, ty, 764) * 900);
            (function (xx, yy, ww, hh, sd) {
              decorateTile(yy, function (gc, tt, ll) { drawRock(gc, xx, yy, ww, hh, sd, tt, ll); }, list);
            })(rx1, ry1, rw, rh, rseed);
          }
        }
        if ((art === 'sand' || art === 'shore') && !isRes && hash(tx, ty, 771) < 0.012) {
          var adjWater = artIsWater(artAt(tx - 1, ty)) || artIsWater(artAt(tx + 1, ty)) ||
            artIsWater(artAt(tx, ty - 1)) || artIsWater(artAt(tx, ty + 1));
          if (adjWater) {
            var sxg = tx * TS + 4 + Math.floor(hash(tx, ty, 772) * 8);
            var syg = ty * TS + 13;
            var sleft = hash(tx, ty, 773) < 0.5;
            (function (xx, yy, left, ph0) {
              decorateTile(yy, function (gc, tt, ll) { drawGull(gc, xx, yy, left, tt + ph0); }, list);
            })(sxg, syg, sleft, hash(tx, ty, 774));
          }
        }
      }
    }
  }

  function drawVillage(ctx, gState, x, y, facing, step, t) {
    ensureInit();
    x = (typeof x === 'number' && isFinite(x)) ? x : 12;
    y = (typeof y === 'number' && isFinite(y)) ? y : 24;
    t = Number(t);
    if (!isFinite(t)) t = 0;
    gState = normalizeState(gState);
    var lit = lightFlagOf(gState);

    var map = mapForState(gState);
    var A = (typeof window !== 'undefined' && window.Atlas && typeof window.Atlas === 'object') ? window.Atlas : null;
    var rows = (map && Array.isArray(map.rows)) ? map.rows : [];
    var mapW = 32, mapH = 34;
    if (rows.length) {
      mapW = String(rows[0] || '').length || 32;
      mapH = rows.length;
    }
    var worldW = mapW * TS, worldH = mapH * TS;

    var tileCache = {};
    function tileAt(tx, ty) {
      if (!map || tx < 0 || ty < 0 || tx >= mapW || ty >= mapH) return null;
      var key = tx + ',' + ty;
      if (ownProp(tileCache, key)) return tileCache[key];
      var tile = (A && typeof A.tile === 'function') ? A.tile(gState, tx, ty) : null;
      tileCache[key] = tile || null;
      return tileCache[key];
    }
    function artAt(tx, ty) {
      var tile = tileAt(tx, ty);
      return (tile && tile.art) ? String(tile.art) : 'void';
    }

    var activeEvents = (A && map && typeof A.events === 'function') ? (A.events(gState) || []) : [];
    var rawBuildings = (A && map && typeof A.buildings === 'function') ? (A.buildings(gState) || []) : [];
    var buildingList = [];
    var cottageOrdinal = 0;
    for (var bi = 0; bi < rawBuildings.length; bi++) {
      var rb = rawBuildings[bi];
      if (!rb || rb.active === false) continue;
      var eb = enrichBuilding(rb, map);
      var variant = buildingVariant(eb, cottageOrdinal);
      if (variant !== 'gate') cottageOrdinal++;
      buildingList.push({ raw: rb, b: eb, variant: variant });
    }

    var footX = (x + 0.5) * TS, footY = (y + 0.5) * TS;
    var maxCamX = Math.max(0, worldW - VIEW_W), maxCamY = Math.max(0, worldH - VIEW_H);
    var tx = clamp(footX - 128, 0, maxCamX);
    var ty = clamp(footY - 132, 0, maxCamY);
    var mapKey = (map && map.id !== undefined) ? String(map.id) : String(gState.map || '');
    if (!cam.init || cam.mapId !== mapKey || t < cam.lastT || (t - cam.lastT) > 0.22 ||
        Math.abs(footX - cam.lastFootX) > 96 || Math.abs(footY - cam.lastFootY) > 96) {
      cam.x = tx; cam.y = ty; cam.init = true;
    } else {
      var dt = Math.max(0, t - cam.lastT);
      var k = 1 - Math.exp(-dt * 9);
      cam.x += (tx - cam.x) * k;
      cam.y += (ty - cam.y) * k;
    }
    cam.lastT = t; cam.lastFootX = footX; cam.lastFootY = footY; cam.mapId = mapKey;
    var camX, camY;
    if (worldW <= VIEW_W) camX = -Math.round((VIEW_W - worldW) / 2);
    else camX = clamp(Math.round(cam.x), 0, maxCamX);
    if (worldH <= VIEW_H) camY = -Math.round((VIEW_H - worldH) / 2);
    else camY = clamp(Math.round(cam.y), 0, maxCamY);

    ctx.save();
    ctx.fillStyle = '#0a1428';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.translate(-camX, -camY);

    var visTx0 = Math.floor(camX / TS), visTx1 = Math.floor((camX + VIEW_W - 1) / TS);
    var visTy0 = Math.floor(camY / TS), visTy1 = Math.floor((camY + VIEW_H - 1) / TS);

    /* 1 — animated water tiles */
    var frames = getWaterFrames(lit);
    var wf = frames[(((Math.floor(t * 7) % WATER_FRAMES) + WATER_FRAMES) % WATER_FRAMES)];
    for (var wty = visTy0; wty <= visTy1; wty++) {
      for (var wtx = visTx0; wtx <= visTx1; wtx++) {
        if (!artIsWater(artAt(wtx, wty))) continue;
        drawWaterTile(ctx, wf, wtx, wty);
      }
    }

    /* 2 — animated light shafts and water glints (under land tiles) */
    if (lit) drawLitShafts(ctx, camX, camY, t, artAt, mapW, mapH);
    drawLitWater(ctx, camX, camY, t, lit, artAt, mapW, mapH);

    /* 3 — map-driven terrain tiles */
    var tileSet = lit ? TILES_LIT : TILES;
    for (var ty2 = visTy0; ty2 <= visTy1; ty2++) {
      for (var tx2 = visTx0; tx2 <= visTx1; tx2++) {
        var art = artAt(tx2, ty2);
        if (!art || art === 'void' || artIsWater(art)) continue;
        var arr = tileSet[art] || tileSet.grass;
        if (!arr || !arr.length) continue;
        var vi = Math.floor(hash(tx2, ty2, 97 + art.charCodeAt(0)) * arr.length) % arr.length;
        ctx.drawImage(arr[vi], tx2 * TS, ty2 * TS);
      }
    }

    /* 4 — shoreline foam and wet edges around every water body */
    drawWaterEdges(ctx, camX, camY, t, lit, artAt, mapW, mapH);

    /* 5 — dock tile trim, ropes and plaza medallion */
    var dockAt = function (a, b) { return artIsDock(artAt(a, b)); };
    for (var dty = Math.max(0, visTy0); dty <= Math.min(mapH - 1, visTy1); dty++) {
      for (var dtx = Math.max(0, visTx0); dtx <= Math.min(mapW - 1, visTx1); dtx++) {
        if (artIsDock(artAt(dtx, dty))) drawDockEdges(ctx, dtx, dty, lit, dockAt);
      }
    }
    drawDockRopesGeneral(ctx, camX, camY, t, lit, artAt, mapW, mapH);
    drawPlazaDecal(camX, camY, ctx, artAt, mapW, mapH);

    /* 6 — reserve tiles around buildings/events so generated greenery stays clear */
    var reserved = {};
    function reserve(txr, tyr) {
      if (txr >= 0 && tyr >= 0 && txr < mapW && tyr < mapH) reserved[txr + ',' + tyr] = true;
    }
    for (var rbi = 0; rbi < buildingList.length; rbi++) {
      var rb0 = buildingList[rbi].raw;
      var bw = Number(rb0.w), bh = Number(rb0.h);
      if (!isFinite(bw) || bw < 1) bw = 5;
      if (!isFinite(bh) || bh < 1) bh = 4;
      var bx0 = Math.floor(Number(rb0.x) || 0), by0 = Math.floor(Number(rb0.y) || 0);
      for (var rdy = -1; rdy <= Math.ceil(bh); rdy++) {
        for (var rdx = -1; rdx <= Math.ceil(bw); rdx++) reserve(bx0 + rdx, by0 + rdy);
      }
    }
    for (var rei = 0; rei < activeEvents.length; rei++) {
      var rev = activeEvents[rei];
      if (!rev) continue;
      var rex = Number(rev.x), rey = Number(rev.y);
      if (isFinite(rex) && isFinite(rey)) {
        for (var rry = -1; rry <= 1; rry++) {
          for (var rrx = -1; rrx <= 1; rrx++) reserve(Math.floor(rex) + rrx, Math.floor(rey) + rry);
        }
      }
    }

    /* 7 — depth-sorted actors */
    var actors = [];
    for (var bIdx = 0; bIdx < buildingList.length; bIdx++) {
      (function (entry) {
        var bld = entry.b;
        var door = buildingDoorTile(bld);
        var doorXpx = door.x * TS, doorYpx = door.y * TS;
        var baseY = doorYpx + (entry.variant === 'gate' ? 24 : (entry.variant === 'right' ? 23 : 22));
        actors.push({
          y: baseY,
          draw: function (gc, tt, ll) {
            if (trySettlementBuilding(gc, bld, doorXpx, doorYpx, tt, ll)) return;
            drawVillageBuilding(gc, bld, tt, ll, entry.variant);
          }
        });
      })(buildingList[bIdx]);
    }

    for (var evIdx = 0; evIdx < activeEvents.length; evIdx++) {
      (function (ev, idx) {
        if (!ev || ev._building || ev.building) return;
        var evx = Number(ev.x), evy = Number(ev.y);
        if (!isFinite(evx) || !isFinite(evy)) return;
        var tileX = evx * TS, tileY = evy * TS;
        var ex = (evx + 0.5) * TS, ey = (evy + 0.5) * TS;
        var art = String(ev.art || '').toLowerCase();
        var boatOff = 0;
        if (artIsDock(artAt(Math.floor(evx) - 1, Math.floor(evy)))) boatOff = 33;
        else if (artIsDock(artAt(Math.floor(evx) + 1, Math.floor(evy)))) boatOff = -33;
        if (art === 'prop') {
          var propName = String(ev.prop || '').toLowerCase();
          var worldProp = propName === 'lamp' || propName === 'well' || propName === 'fountain' || propName === 'boat' || propName === 'skiff';
          actors.push({
            y: tileY + 15,
            draw: function (gc, tt, ll) {
              if (!worldProp && trySettlementProp(gc, ev, tileX, tileY, tt, ll)) return;
              drawPropArt(gc, ev.prop, tileX, tileY, tt, ll, ev, (propName === 'boat' || propName === 'skiff') ? boatOff : 0);
            }
          });
          return;
        }
        if (isNpcEvent(ev)) {
          var style = npcStyleFor(ev);
          var phase = (idx * 1.7) % 5;
          var pos0 = npcPosition(ev, t, phase);
          actors.push({
            y: pos0.y + 7,
            draw: function (gc, tt, ll) {
              var pos = npcPosition(ev, tt, phase);
              if (style === 'maren') {
                drawMaren(gc, pos.x, pos.y, tt, ll);
                return;
              }
              if (art === 'npc' && trySettlementNpc(gc, ev, tileX, tileY, tt, ll)) return;
              drawVillager(gc, pos.x, pos.y, style, phase, tt, pos.pose);
            }
          });
          return;
        }
        var base = (art === 'sign' || art === 'notice' || art === 'well' || art === 'lamp') ? tileY + 17 : tileY + 15;
        actors.push({
          y: base,
          draw: function (gc, tt, ll) { drawSpecialEvent(gc, ev, tileX, tileY, tt, ll, boatOff); }
        });
      })(activeEvents[evIdx], evIdx);
    }

    /* 8 — tile-derived decorations (flowers, shrubs, trees, docks, boats, rocks) */
    var decorations = [];
    buildDecorations(decorations, visTx0, visTx1, visTy0, visTy1, mapW, mapH, reserved, artAt, tileAt);
    for (var di = 0; di < decorations.length; di++) actors.push(decorations[di]);

    actors.push({ y: footY, draw: function (gc) { drawPlayer(gc, x, y, facing, step); } });
    actors.sort(function (a, b2) { return a.y - b2.y; });
    for (var ai = 0; ai < actors.length; ai++) actors[ai].draw(ctx, t, lit);

    if (lit) drawLitMotes(ctx, camX, camY, t, worldW, worldH);

    ctx.restore();
  }

  window.VillageArt = {
    draw: drawVillage,
    title: drawTitle,
    terrain: ['grass', 'sand', 'road', 'sea', 'river', 'mountain', 'tree', 'floor', 'wall', 'bridge', 'broken', 'path', 'plank', 'rug', 'stone', 'water', 'flowers', 'block', 'dirt', 'dock', 'pier', 'cobble', 'plaza', 'shore', 'fence', 'hill'],
    arts: ['town', 'tower', 'forest', 'shrine', 'beach', 'bridge', 'chest', 'fight', 'npc', 'pet', 'offering', 'stairs', 'door', 'bed', 'counter', 'crystal', 'switch', 'rock', 'sign', 'gate', 'cottage', 'maren', 'elder', 'fisher', 'villager', 'merchant', 'innkeeper', 'smith', 'temple', 'shop', 'inn', 'store', 'house', 'well', 'lamp', 'notice', 'boat', 'skiff', 'pier', 'drain', 'fountain', 'ending', 'prop', 'stairsUp', 'stairsDown', 'altar']
  };
  window.FieldArt = {
    draw: function (ctx, gOrX, xOrY, yOrFacing, facingOrStep, stepOrT, tOrLit) {
      if (gOrX && typeof gOrX === 'object') {
        return drawVillage(ctx, gOrX, xOrY, yOrFacing, facingOrStep, stepOrT, tOrLit);
      }
      var fake = { map: defaultMapId(), level: 1, flags: {}, items: {}, won: {} };
      if (tOrLit) {
        var mf = manifestOf();
        var key = mf && typeof mf.lightFlag === 'string' ? mf.lightFlag : '';
        if (key) fake.flags[key] = true;
      }
      return drawVillage(ctx, fake, gOrX, xOrY, yOrFacing, facingOrStep, stepOrT);
    },
    title: drawTitle,
    walkable: function (x, y) {
      if (typeof x !== 'number' || typeof y !== 'number' || !isFinite(x) || !isFinite(y)) return false;
      var txw = Math.floor(x), tyw = Math.floor(y);
      var A = (typeof window !== 'undefined' && window.Atlas) ? window.Atlas : null;
      if (!A || typeof A.tile !== 'function') return false;
      var fake = { map: defaultMapId(), level: 1, flags: {}, items: {}, won: {} };
      return !!A.tile(fake, txw, tyw).walk;
    }
  };
})();
