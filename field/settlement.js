/* Tower of Tides — Settlement building, prop and character art
   Classic script. Exposes window.SettlementArt:
     building(ctx, b, doorXpx, doorYpx, t, lit) -> boolean
     prop(ctx, ev, x, y, t, lit)               -> boolean
     npc(ctx, ev, x, y, t, lit)                -> boolean
   All coordinates are tile TOP LEFT pixels. Buildings are drawn around the
   door tile supplied by the caller; doorXpx/doorYpx is the top-left of the
   door tile, not the centre of the footprint. */
(function () {
  'use strict';

  var TS = 16, SIDE = 16, TOP = 32;

  var VALID = {
    inn: 1, apothecary: 1, smith: 1, temple: 1, tavern: 1,
    elder: 1, warehouse: 1, fisher: 1, cottage: 1, stall: 1
  };

  var DEFAULT_ROOF = {
    inn: '#a94732', apothecary: '#3f8a6a', smith: '#4c5769',
    temple: '#b98f45', tavern: '#b8582d', elder: '#858a4d',
    warehouse: '#506a78', fisher: '#3c7ca0', cottage: '#c14b32',
    stall: '#bf463a'
  };

  var DEFAULT_WALLS = {
    inn: 'timber', apothecary: 'timber', smith: 'stone',
    temple: 'stone', tavern: 'timber', elder: 'timber',
    warehouse: 'timber', fisher: 'timber', cottage: 'timber',
    stall: 'timber'
  };

  var DEFAULT_ICON = {
    inn: 'bed', apothecary: 'flask', smith: 'anvil', temple: 'sun',
    tavern: 'mug', elder: 'book', warehouse: 'crate',
    fisher: 'fish', cottage: 'flower', stall: 'coin'
  };

  var DEFAULT_THEME = {
    inn: 'wood', apothecary: 'green', smith: 'iron', temple: 'navy',
    tavern: 'wood', elder: 'wood', warehouse: 'iron',
    fisher: 'teal', cottage: 'wood', stall: 'market'
  };

  var SIGN_ALIASES = {
    bed: 'bed', inn: 'bed', lodging: 'bed', room: 'bed', rest: 'bed',
    flask: 'flask', potion: 'flask', bottle: 'flask', apothecary: 'flask',
    herb: 'flask', heal: 'flask', cross: 'flask', mortar: 'flask',
    anvil: 'anvil', hammer: 'anvil', smith: 'anvil', forge: 'anvil',
    metal: 'anvil',
    sun: 'sun', ankh: 'sun', temple: 'sun', shrine: 'sun', light: 'sun',
    mug: 'mug', ale: 'mug', beer: 'mug', tavern: 'mug', drink: 'mug',
    book: 'book', scholar: 'book', elder: 'book', lore: 'book', sage: 'book',
    crate: 'crate', box: 'crate', warehouse: 'crate', cargo: 'crate',
    fish: 'fish', net: 'fish', fisher: 'fish', anchor: 'anchor', sail: 'fish',
    flower: 'flower', cottage: 'flower', house: 'flower', rose: 'flower',
    coin: 'coin', market: 'coin', stall: 'coin', shop: 'coin',
    star: 'star', leaf: 'leaf', bread: 'bread', key: 'key',
    shield: 'shield', wheel: 'wheel'
  };

  /* ------------------------------------------------------------------ */
  /*  small pixel helpers                                                */
  /* ------------------------------------------------------------------ */
  function P(g, x, y, w, h, c) {
    if (w <= 0 || h <= 0) return;
    g.fillStyle = c;
    g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }
  function discPx(g, cx, cy, r, c) {
    for (var y = -r; y <= r; y++) {
      var half = Math.floor(Math.sqrt(Math.max(0, r * r - y * y)));
      P(g, cx - half, cy + y, half * 2 + 1, 1, c);
    }
  }
  function linePx(g, x0, y0, x1, y1, c) {
    x0 = Math.round(x0); y0 = Math.round(y0);
    x1 = Math.round(x1); y1 = Math.round(y1);
    var dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    var sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    var err = dx + dy;
    for (var i = 0; i < 500; i++) {
      P(g, x0, y0, 1, 1, c);
      if (x0 === x1 && y0 === y1) break;
      var e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  function hash(x, y, s) {
    var n = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    n ^= n >>> 16;
    return (n >>> 0) / 4294967296;
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function num(v, d) {
    var n = Number(v);
    return isFinite(n) ? n : d;
  }

  /* ------------------------------------------------------------------ */
  /*  colour helpers                                                     */
  /* ------------------------------------------------------------------ */
  function normalizeHex(v, fallback) {
    var s = typeof v === 'string' ? v.trim().toLowerCase() : '';
    if (s.charAt(0) !== '#') s = '#' + s;
    if (/^#[0-9a-f]{3}$/.test(s)) {
      s = '#' + s.charAt(1) + s.charAt(1) + s.charAt(2) + s.charAt(2) + s.charAt(3) + s.charAt(3);
    }
    if (/^#[0-9a-f]{6}$/.test(s)) return s;
    return fallback;
  }
  function parseHex(h) {
    h = normalizeHex(h, '#808080');
    return {
      r: parseInt(h.slice(1, 3), 16),
      g: parseInt(h.slice(3, 5), 16),
      b: parseInt(h.slice(5, 7), 16)
    };
  }
  function toHex(r, g, b) {
    function h2(v) {
      var s = Math.round(clamp(v, 0, 255)).toString(16);
      return s.length < 2 ? '0' + s : s;
    }
    return '#' + h2(r) + h2(g) + h2(b);
  }
  function mixHex(a, b, t) {
    var A = parseHex(a), B = parseHex(b);
    return toHex(
      A.r + (B.r - A.r) * t,
      A.g + (B.g - A.g) * t,
      A.b + (B.b - A.b) * t
    );
  }
  function makeRoofPal(hex) {
    var base = normalizeHex(hex, '#a94732');
    return {
      base: base,
      main: mixHex(base, '#ffffff', 0.06),
      light: mixHex(base, '#ffe8b8', 0.28),
      hi: mixHex(base, '#fff4cf', 0.5),
      glow: mixHex(base, '#ffd27a', 0.62),
      shade: mixHex(base, '#1a1426', 0.2),
      dark: mixHex(base, '#17111f', 0.4),
      deep: mixHex(base, '#100c18', 0.58),
      ridge: mixHex(base, '#17101d', 0.48),
      ridgeHi: mixHex(base, '#fff0c6', 0.38),
      outline: mixHex(base, '#0d0a14', 0.76)
    };
  }

  var WOOD = {
    dark: '#3a2118', base: '#6a4029', light: '#a2683d', hi: '#dba469',
    deep: '#231318', outline: '#1c121a', rope: '#e9d3a0', ropeD: '#8a6844'
  };
  var IRON = {
    outline: '#121522', dark: '#242938', base: '#3e465c', light: '#6d7b95',
    hi: '#aebbd0', glow: '#ffe3a0'
  };

  var STONE = {
    warm: { base: '#c9bfa4', light: '#e8dec2', hi: '#f8f0d8', dark: '#9b907a', shade: '#766e63', mortar: '#6d665c', outline: '#2b2535', crack: '#5c544f' },
    cool: { base: '#8d98a7', light: '#b7c1cd', hi: '#dbe3eb', dark: '#5c677a', shade: '#434e63', mortar: '#3a4457', outline: '#1a2030', crack: '#2c3445' },
    temple: { base: '#ddd5bd', light: '#f5eed8', hi: '#fffbe8', dark: '#b2a98f', shade: '#8a8372', mortar: '#857d69', outline: '#2c2838', crack: '#6b6459' },
    forge: { base: '#857f74', light: '#b4ad9d', hi: '#ddd5c0', dark: '#59544f', shade: '#413d3e', mortar: '#333033', outline: '#1b1820', crack: '#2a272a' }
  };
  var STONE_STYLE = {
    inn: 'warm', apothecary: 'warm', smith: 'forge', temple: 'temple',
    tavern: 'warm', elder: 'warm', warehouse: 'cool', fisher: 'cool',
    cottage: 'warm', stall: 'warm'
  };

  var TIMBER = {
    cream: { plaster: '#f0e0bc', light: '#fcf1d2', dark: '#d2bb90', beam: '#5a3a2c', beamL: '#8a5c3c', beamD: '#3a231c', out: '#241722' },
    warm: { plaster: '#eccb9a', light: '#f9e2ba', dark: '#c9a273', beam: '#4e2f22', beamL: '#7c4d32', beamD: '#301c17', out: '#201316' },
    sage: { plaster: '#e1e7cc', light: '#f3f7e0', dark: '#b9c4a1', beam: '#3f5a49', beamL: '#62856c', beamD: '#2a3e36', out: '#18251f' },
    ochre: { plaster: '#efddb0', light: '#fbf0ce', dark: '#cbb386', beam: '#4a3426', beamL: '#77563a', beamD: '#30211a', out: '#1e1512' },
    blue: { plaster: '#c6d9da', light: '#e4f0ec', dark: '#96b1bb', beam: '#355062', beamL: '#577a8c', beamD: '#223845', out: '#14232e' }
  };
  var TIMBER_STYLE = {
    inn: 'cream', apothecary: 'sage', smith: 'warm', temple: 'ochre',
    tavern: 'warm', elder: 'ochre', warehouse: 'warm', fisher: 'blue',
    cottage: 'cream', stall: 'warm'
  };

  function glassPalette(lit, kind) {
    if (lit) {
      if (kind === 'forge') return { main: '#ff9a3c', light: '#ffd35e', dark: '#d5562c', deep: '#8a2e22', hi: '#fff6c4' };
      if (kind === 'green') return { main: '#8fe08a', light: '#c8ffb4', dark: '#4a9a6a', deep: '#25604a', hi: '#f4ffe0' };
      if (kind === 'cool') return { main: '#9fdcff', light: '#dcf6ff', dark: '#4f8fc2', deep: '#2b5c8c', hi: '#ffffff' };
      if (kind === 'saint') return { main: '#ffd35e', light: '#fff0a8', dark: '#b55a9a', deep: '#5a3a9a', hi: '#fffbe8' };
      return { main: '#ffd35e', light: '#fff1a4', dark: '#e08b36', deep: '#a85a2a', hi: '#fffbe0' };
    }
    if (kind === 'forge') return { main: '#e86a2c', light: '#ffb14e', dark: '#a63a24', deep: '#5c2224', hi: '#ffe08a' };
    if (kind === 'green') return { main: '#3f8070', light: '#79bfa8', dark: '#235050', deep: '#153440', hi: '#b2e8d0' };
    if (kind === 'saint') return { main: '#3a5d92', light: '#7fb0d4', dark: '#7a3d78', deep: '#252f58', hi: '#c4ddf2' };
    if (kind === 'cool') return { main: '#2f6088', light: '#6da6c8', dark: '#1c3c5e', deep: '#12263e', hi: '#9fd4ea' };
    return { main: '#294c75', light: '#6ea9cc', dark: '#172d4d', deep: '#101f36', hi: '#a6d4ea' };
  }

  function stonePalette(spec) {
    return STONE[STONE_STYLE[spec.style]] || STONE.warm;
  }
  function timberPalette(spec) {
    return TIMBER[TIMBER_STYLE[spec.style]] || TIMBER.cream;
  }

  /* ------------------------------------------------------------------ */
  /*  wall materials                                                     */
  /* ------------------------------------------------------------------ */
  function stoneWall(g, x, y, w, h, pal, seed) {
    if (w <= 0 || h <= 0) return;
    P(g, x, y, w, h, pal.base);
    var row, bx, by, sw, sx, v;
    for (row = 0, by = y; by < y + h; by += 6, row++) {
      for (bx = x - ((row % 2) ? 5 : 0); bx < x + w; bx += 10) {
        sx = Math.max(x, bx);
        sw = Math.min(x + w, bx + 10) - sx;
        if (sw <= 0) continue;
        v = hash(bx, by, seed);
        P(g, sx, by, sw, Math.min(6, y + h - by), v < 0.24 ? pal.light : (v > 0.78 ? pal.dark : pal.base));
      }
    }
    for (row = 0, by = y; by < y + h; by += 6, row++) {
      if (by > y) P(g, x, by, w, 1, pal.mortar);
      var off = (row % 2) ? 5 : 0;
      for (bx = x + off; bx < x + w; bx += 10) {
        if (bx > x) P(g, bx, by, 1, Math.min(6, y + h - by), pal.mortar);
      }
    }
    for (var i = 0; i < 7; i++) {
      var px = x + 2 + Math.floor(hash(i, seed, 31) * Math.max(1, w - 5));
      var py = y + 2 + Math.floor(hash(i, seed, 32) * Math.max(1, h - 5));
      P(g, px, py, 2 + (i % 2), 1, i % 2 ? pal.light : pal.crack);
    }
    P(g, x, y, 2, h, pal.light);
    P(g, x, y, 1, h, pal.outline);
    P(g, x, y, w, 1, pal.hi);
    P(g, x, y, w, 2, mixHex(pal.base, '#1a1624', 0.18));
    P(g, x + w - 3, y, 3, h, pal.dark);
    P(g, x + w - 1, y, 1, h, pal.outline);
    P(g, x, y + h - 2, w, 2, pal.shade);
  }

  function marbleWall(g, x, y, w, h, pal, seed) {
    P(g, x, y, w, h, pal.base);
    for (var i = 0; i < Math.max(3, Math.floor(h / 12)); i++) {
      var py = y + 5 + i * 12;
      if (py < y + h - 2) P(g, x + 1, py, w - 2, 1, pal.mortar);
    }
    for (var j = 0; j < 6; j++) {
      var px = x + 3 + Math.floor(hash(j, seed, 71) * Math.max(1, w - 8));
      var py2 = y + 3 + Math.floor(hash(j, seed, 72) * Math.max(1, h - 7));
      P(g, px, py2, 1 + (j % 2) * 2, 1, j % 3 ? pal.light : pal.dark);
    }
    for (var k = 0; k < 3; k++) {
      var vx = x + 4 + Math.floor(hash(k, seed, 73) * Math.max(1, w - 10));
      var vy = y + 5 + Math.floor(hash(k, seed, 74) * Math.max(1, h - 18));
      linePx(g, vx, vy, vx + 3, vy + 4, pal.dark);
      P(g, vx + 2, vy + 3, 1, 2, pal.light);
    }
    P(g, x, y, 2, h, pal.light);
    P(g, x, y, 1, h, pal.outline);
    P(g, x, y, w, 1, pal.hi);
    P(g, x, y, w, 2, pal.shade);
    P(g, x + w - 3, y, 3, h, pal.dark);
    P(g, x + w - 1, y, 1, h, pal.outline);
    P(g, x, y + h - 2, w, 2, pal.shade);
  }

  function timberWall(g, x, y, w, h, pal, seed, opts) {
    opts = opts || {};
    P(g, x, y, w, h, pal.plaster);
    var i, px, py;
    for (i = 0; i < Math.max(6, Math.floor(w * h / 210)); i++) {
      px = x + 3 + Math.floor(hash(i, seed, 41) * Math.max(1, w - 7));
      py = y + 3 + Math.floor(hash(i, seed, 42) * Math.max(1, h - 7));
      P(g, px, py, 2 + (i % 2), 1, i % 2 ? pal.light : pal.dark);
    }
    for (i = 0; i < 3; i++) {
      px = x + 4 + Math.floor(hash(i, seed, 43) * Math.max(1, w - 10));
      py = y + 5 + Math.floor(hash(i, seed, 44) * Math.max(1, h - 14));
      P(g, px, py, 1, 3, pal.dark);
    }
    P(g, x, y, 4, h, pal.beam);
    P(g, x, y, 1, h, pal.beamL);
    P(g, x + 1, y, 1, h, pal.beamD);
    P(g, x + w - 4, y, 4, h, pal.beam);
    P(g, x + w - 4, y, 1, h, pal.beamL);
    P(g, x + w - 1, y, 1, h, pal.beamD);
    P(g, x + 4, y, w - 8, 3, pal.beam);
    P(g, x + 4, y, w - 8, 1, pal.beamL);
    P(g, x + 4, y + 3, w - 8, 1, pal.beamD);
    if (h > 34 && opts.midBeam !== false) {
      var my = y + Math.round(h * 0.52);
      P(g, x + 4, my, w - 8, 3, pal.beam);
      P(g, x + 4, my, w - 8, 1, pal.beamL);
      P(g, x + 4, my + 3, w - 8, 1, pal.beamD);
    }
    linePx(g, x + 4, y + 5, x + 11, y + 12, pal.beam);
    linePx(g, x + 5, y + 5, x + 12, y + 12, pal.beamL);
    linePx(g, x + w - 5, y + 5, x + w - 12, y + 12, pal.beam);
    linePx(g, x + w - 6, y + 5, x + w - 13, y + 12, pal.beamL);
    if (opts.verticalMid) {
      P(g, x + Math.round(w / 2) - 1, y + 3, 2, h - 3, pal.beam);
      P(g, x + Math.round(w / 2) - 1, y + 3, 1, h - 3, pal.beamL);
    }
    P(g, x, y, w, 2, 'rgba(20,16,28,0.24)');
    P(g, x, y + h - 3, w, 3, pal.beamD);
    P(g, x, y + h - 3, w, 1, pal.beam);
  }

  function plankWall(g, x, y, w, h, cols, seed) {
    var bw = 5;
    for (var bx = x, i = 0; bx < x + w; bx += bw, i++) {
      var c = cols[Math.floor(hash(i, seed, 51) * cols.length) % cols.length];
      var pw = Math.min(bw, x + w - bx);
      P(g, bx, y, pw, h, c);
      P(g, bx, y, 1, h, cols[0]);
      if (pw > 2) P(g, bx + 1, y + 2, 1, h - 4, cols[3]);
      P(g, bx + pw - 1, y, 1, h, cols[2]);
      for (var k = 0; k < 2; k++) {
        if (hash(i, k, seed + 5) < 0.5) {
          var ny = y + 4 + Math.floor(hash(i, k, seed + 6) * Math.max(1, h - 8));
          P(g, bx + 2, ny, 1, 1, cols[4]);
        }
      }
      if (hash(i, 9, seed) < 0.24 && h > 16) {
        var ky = y + 8 + Math.floor(hash(i, 9, seed + 1) * (h - 16));
        P(g, bx + 2, ky, 2, 2, cols[4]);
        P(g, bx + 2, ky, 1, 1, cols[2]);
      }
    }
    P(g, x, y, w, 4, cols[0]);
    P(g, x, y, w, 1, cols[1]);
    P(g, x, y + 4, w, 1, cols[2]);
    P(g, x, y + h - 4, w, 4, cols[0]);
    P(g, x, y + h - 4, w, 1, cols[1]);
    P(g, x, y + h - 1, w, 1, cols[4]);
    P(g, x, y, 2, h, cols[1]);
    P(g, x, y, 1, h, cols[0]);
    P(g, x, y, w, 2, 'rgba(18,14,24,0.22)');
  }

  function clapboardWall(g, x, y, w, h, pal, seed) {
    var cols = [pal.plaster, pal.light, pal.dark];
    for (var yy = y, i = 0; yy < y + h; yy += 5, i++) {
      var base = i % 2 ? pal.plaster : mixHex(pal.plaster, pal.dark, 0.2);
      P(g, x, yy, w, Math.min(5, y + h - yy), base);
      P(g, x, yy, w, 1, i % 2 ? pal.light : pal.plaster);
      if (yy + 4 < y + h) P(g, x, yy + 4, w, 1, pal.dark);
      if (yy + 5 < y + h) P(g, x, yy + 5, w, 1, mixHex(pal.dark, pal.out, 0.35));
      for (var nx = x + 2 + ((i * 3) % 5); nx < x + w - 2; nx += 11) {
        if (yy + 2 < y + h) P(g, nx, yy + 2, 1, 1, pal.dark);
        if (yy + 1 < y + h && hash(nx, yy, seed) < 0.22) P(g, nx + 3, yy + 1, 2, 1, pal.light);
      }
    }
    for (var k = 0; k < 4; k++) {
      var px = x + 4 + Math.floor(hash(k, seed, 61) * Math.max(1, w - 8));
      var py = y + 4 + Math.floor(hash(k, seed, 62) * Math.max(1, h - 8));
      P(g, px, py, 1, 3, pal.dark);
    }
    P(g, x, y, 3, h, pal.beam);
    P(g, x, y, 1, h, pal.beamL);
    P(g, x + w - 3, y, 3, h, pal.beam);
    P(g, x + w - 1, y, 1, h, pal.beamD);
    P(g, x, y, w, 3, pal.beam);
    P(g, x, y, w, 1, pal.beamL);
    P(g, x, y + h - 3, w, 3, pal.beam);
    P(g, x, y + h - 1, w, 1, pal.beamD);
    P(g, x, y, w, 2, 'rgba(16,22,34,0.26)');
  }

  function paintWall(g, x, y, w, h, spec, opts) {
    opts = opts || {};
    var useStone = spec.walls === 'stone';
    if (opts.forceStone) useStone = true;
    if (opts.forceTimber) useStone = false;
    if (useStone) {
      var sp = opts.stonePal || stonePalette(spec);
      if (spec.style === 'temple') marbleWall(g, x, y, w, h, sp, opts.seed || 11);
      else stoneWall(g, x, y, w, h, sp, opts.seed || 11);
      return;
    }
    var tp = opts.timberPal || timberPalette(spec);
    if (spec.style === 'fisher' && !opts.plainTimber) clapboardWall(g, x, y, w, h, tp, opts.seed || 11);
    else if (spec.style === 'warehouse' && !opts.plainTimber) {
      plankWall(g, x, y, w, h, ['#6d5238', '#b98b58', '#8e6a42', '#d5a66c', '#4d3526'], opts.seed || 11);
    } else timberWall(g, x, y, w, h, tp, opts.seed || 11, opts);
  }

  function foundation(g, x, y, w, h, pal, seed) {
    P(g, x, y, w, h, pal.outline);
    P(g, x + 1, y + 1, w - 2, h - 2, pal.base);
    for (var bx = x + 1, i = 0; bx < x + w - 1; bx += 8, i++) {
      var bw = Math.min(8, x + w - 1 - bx);
      P(g, bx, y + 1, bw - 1, h - 2, i % 2 ? pal.light : pal.base);
      P(g, bx, y + 1, bw - 1, 1, pal.hi);
      P(g, bx, y + h - 2, bw - 1, 1, pal.dark);
      if (bw > 2) P(g, bx + bw - 1, y + 1, 1, h - 2, pal.mortar);
    }
    if (h > 5) {
      var my = y + Math.floor(h / 2);
      P(g, x + 1, my, w - 2, 1, pal.mortar);
      for (var vx = x + 5; vx < x + w - 2; vx += 8) P(g, vx, y + 1, 1, h - 2, pal.mortar);
    }
    P(g, x, y, w, 1, pal.outline);
    P(g, x, y + h - 1, w, 1, pal.outline);
  }

  function drawStep(g, cx, y, halfW, pal) {
    if (y + 3 > g._limitBottom && g._limitBottom) return;
    P(g, cx - halfW, y, halfW * 2, 3, pal.outline || '#2b2535');
    P(g, cx - halfW + 1, y, halfW * 2 - 2, 1, pal.hi || '#f8f0d8');
    P(g, cx - halfW, y + 1, halfW * 2, 1, pal.light || '#e8dec2');
    P(g, cx - halfW + 1, y + 2, halfW * 2 - 2, 1, pal.base || '#c9bfa4');
  }

  /* ------------------------------------------------------------------ */
  /*  roof renderers                                                     */
  /* ------------------------------------------------------------------ */
  function shingleRoof(g, cx, yTop, yBot, halfTop, halfBot, pal, opts) {
    opts = opts || {};
    var rowH = opts.rowH || 4;
    var y0 = Math.round(yTop), y1 = Math.round(yBot);
    var seed = opts.seed || 0;
    for (var y = y0; y <= y1; y++) {
      var t = (y - y0) / Math.max(1, y1 - y0);
      if (opts.curve) t = Math.pow(t, opts.curve);
      var half;
      if (opts.profile) half = Math.round(opts.profile(t, y - y0));
      else {
        var sm = t * t * (3 - 2 * t);
        half = Math.round(halfTop + (halfBot - halfTop) * sm);
      }
      var xl = cx - half, xr = cx + half;
      var band = Math.floor((y - y0) / rowH), by = (y - y0) % rowH;
      var col;
      if (by === 0) col = pal.hi;
      else if (by === 1) col = pal.light;
      else if (by === 2) col = band % 2 ? pal.main : pal.shade;
      else col = band % 2 ? pal.shade : pal.dark;
      if (rowH <= 3) {
        if (by === 0) col = pal.light;
        else if (by === 1) col = band % 2 ? pal.main : pal.shade;
        else col = band % 2 ? pal.dark : pal.deep;
      }
      P(g, xl, y, xr - xl + 1, 1, col);
      if (by === 1 && rowH > 3) {
        var off = ((band * 2 + seed) % 5 + 5) % 5;
        for (var sx = xl + 2 + off; sx < xr - 1; sx += 5) P(g, sx, y, 1, 1, pal.deep);
      }
      if (by === rowH - 1) {
        var off2 = ((band * 3 + seed) % 6 + 6) % 6;
        for (var sx2 = xl + 1 + off2; sx2 < xr - 1; sx2 += 6) P(g, sx2, y, 1, 1, pal.deep);
      }
      if (by <= 1) {
        var glowW = Math.max(2, Math.round((xr - xl) * 0.36));
        P(g, xl + 2, y, Math.min(glowW, Math.max(1, xr - xl - 3)), 1, by === 0 ? pal.hi : pal.light);
      } else {
        var shW = Math.max(2, Math.round((xr - xl) * 0.2));
        P(g, xr - shW, y, shW, 1, pal.deep);
      }
      P(g, xl, y, 1, 1, pal.outline);
      P(g, xr, y, 1, 1, pal.outline);
      if (by === 0 && (xr - xl) > 12) {
        var dx = xl + 4 + ((band * 3 + seed) % Math.max(1, Math.floor((xr - xl) * 0.35)));
        if (dx < xr - 3) P(g, dx, y, 2, 1, pal.glow);
      }
    }
    /* ridge cap */
    P(g, cx - halfTop - 2, y0 - 3, halfTop * 2 + 5, 3, pal.outline);
    P(g, cx - halfTop - 1, y0 - 2, halfTop * 2 + 3, 2, pal.ridge);
    P(g, cx - halfTop, y0 - 2, halfTop * 2 + 1, 1, pal.ridgeHi);
    for (var rx = cx - halfTop; rx <= cx + halfTop; rx += 5) P(g, rx, y0 - 1, 1, 1, pal.outline);
    /* eave fascia */
    if (opts.fascia !== false) {
      var fcol = opts.fasciaColor || '#6a4029';
      var fcolL = opts.fasciaLight || '#e8b77c';
      var fcolD = opts.fasciaDark || '#3a2118';
      var fx = cx - halfBot - 1, fw = halfBot * 2 + 3;
      P(g, fx, y1 + 1, fw, 4, pal.outline);
      P(g, fx + 1, y1 + 1, fw - 2, 1, fcolL);
      P(g, fx + 1, y1 + 2, fw - 2, 2, fcol);
      P(g, fx + 1, y1 + 4, fw - 2, 1, fcolD);
      for (var tx = fx + 4; tx < fx + fw - 3; tx += 7) P(g, tx, y1 + 2, 2, 1, fcolL);
    }
    /* small corbels under the eaves */
    if (opts.corbels !== false) {
      P(g, cx - halfBot + 4, y1 + 5, 3, 2, pal.outline);
      P(g, cx + halfBot - 6, y1 + 5, 3, 2, pal.outline);
    }
  }

  function thatchRoof(g, cx, yTop, yBot, halfTop, halfBot, pal, opts) {
    opts = opts || {};
    var y0 = Math.round(yTop), y1 = Math.round(yBot), seed = opts.seed || 3;
    for (var y = y0; y <= y1; y++) {
      var t = (y - y0) / Math.max(1, y1 - y0);
      var half = Math.round(halfTop + (halfBot - halfTop) * Math.pow(t, 0.72));
      var xl = cx - half, xr = cx + half;
      var band = Math.floor((y - y0) / 4), by = (y - y0) % 4;
      var col = by === 0 ? pal.light : (by === 1 ? pal.main : (by === 2 ? pal.shade : pal.dark));
      P(g, xl, y, xr - xl + 1, 1, col);
      for (var sx = xl + 2; sx < xr - 1; sx += 4) {
        var v = hash(sx, band, seed + 17);
        if (v < 0.24) P(g, sx, y, 1, 1, by <= 1 ? pal.hi : pal.deep);
        else if (v > 0.78) P(g, sx, y, 1, 1, by <= 1 ? pal.dark : pal.outline);
      }
      var glowW = Math.max(2, Math.round((xr - xl) * 0.38));
      if (by <= 1) P(g, xl + 2, y, Math.min(glowW, Math.max(1, xr - xl - 4)), 1, by === 0 ? pal.hi : pal.light);
      var shW = Math.max(2, Math.round((xr - xl) * 0.22));
      P(g, xr - shW, y, shW, 1, by <= 1 ? pal.shade : pal.deep);
      P(g, xl, y, 1, 1, pal.outline);
      P(g, xr, y, 1, 1, pal.outline);
      if (by === 3) {
        for (var tx = xl + 4; tx < xr - 2; tx += 8) P(g, tx, y, 3, 1, pal.outline);
      }
    }
    /* ragged thatch fringe over the wall */
    for (var fx = cx - halfBot + 2; fx <= cx + halfBot - 2; fx += 3) {
      var len = 1 + Math.floor(hash(fx, 3, seed + 20) * 4);
      P(g, fx, y1 + 1, 2, len, hash(fx, 7, seed) < 0.5 ? pal.dark : pal.shade);
      P(g, fx, y1 + 1, 1, Math.max(1, len - 1), pal.main);
      P(g, fx + 1, y1 + len, 1, 1, pal.deep);
      if (hash(fx, 9, seed) < 0.18) P(g, fx, y1, 1, 2, pal.light);
    }
    /* ridge cap tuft */
    P(g, cx - halfTop - 2, y0 - 2, halfTop * 2 + 5, 3, pal.outline);
    P(g, cx - halfTop - 1, y0 - 2, halfTop * 2 + 3, 1, pal.ridgeHi);
    P(g, cx - halfTop, y0 - 1, halfTop * 2 + 1, 1, pal.ridge);
    for (var rx = cx - halfTop; rx <= cx + halfTop; rx += 4) P(g, rx, y0 - 1, 1, 1, pal.outline);
    /* woven binding band */
    var by2 = y0 + Math.round((y1 - y0) * 0.34);
    var bh = Math.round(halfTop + (halfBot - halfTop) * Math.pow((by2 - y0) / Math.max(1, y1 - y0), 0.72));
    P(g, cx - bh + 2, by2, bh * 2 - 3, 2, pal.deep);
    P(g, cx - bh + 3, by2, bh * 2 - 5, 1, pal.ridgeHi);
    for (var kx = cx - bh + 4; kx < cx + bh - 3; kx += 6) P(g, kx, by2, 1, 2, pal.outline);
  }

  /* ------------------------------------------------------------------ */
  /*  windows, doors, architectural details                              */
  /* ------------------------------------------------------------------ */
  function drawWindow(g, x, y, w, h, lit, kind, frame, opts) {
    opts = opts || {};
    var gp = glassPalette(lit, kind);
    var fOut = frame.out || frame.outline || '#241722';
    P(g, x - 2, y - 2, w + 4, h + 4, fOut);
    P(g, x - 1, y - 1, w + 2, h + 2, frame.beam || frame.base || '#5a3a2c');
    P(g, x - 1, y - 1, w + 2, 1, frame.beamL || frame.light || '#8a5c3c');
    P(g, x - 1, y - 1, 1, h + 2, frame.beamL || frame.light || '#8a5c3c');
    P(g, x + w, y - 1, 1, h + 2, frame.beamD || frame.dark || '#3a231c');
    P(g, x, y, w, h, gp.deep);
    var hw = Math.max(2, Math.floor(w / 2));
    var hh = Math.max(2, Math.floor(h / 2));
    /* four panes */
    P(g, x, y, hw, hh, gp.main);
    P(g, x + hw + 1, y, w - hw - 1, hh, gp.main);
    P(g, x, y + hh + 1, hw, h - hh - 1, gp.dark);
    P(g, x + hw + 1, y + hh + 1, w - hw - 1, h - hh - 1, gp.dark);
    /* light edges in each pane */
    P(g, x, y, hw, 1, gp.light);
    P(g, x + hw + 1, y, w - hw - 1, 1, gp.light);
    P(g, x, y, 1, hh, gp.light);
    P(g, x + hw + 1, y, 1, hh, gp.light);
    P(g, x, y + hh + 1, hw, 1, mixHex(gp.dark, gp.main, 0.35));
    P(g, x + hw + 1, y + hh + 1, w - hw - 1, 1, mixHex(gp.dark, gp.main, 0.35));
    if (kind === 'saint') {
      P(g, x + 2, y + 2, 2, 3, '#e64b62');
      P(g, x + hw + 2, y + 2, 2, 3, '#5fd2d8');
      P(g, x + 2, y + hh + 2, 2, 3, gp.light);
      P(g, x + hw + 2, y + hh + 2, 2, 3, '#e64b62');
      P(g, x + Math.floor(w / 2) - 1, y + 1, 2, h - 2, gp.light);
    }
    if (opts.curtains) {
      var c1 = opts.curtain || (lit ? '#fff0c8' : '#e8d6a8');
      var c2 = opts.curtainD || (lit ? '#e0b878' : '#b79766');
      P(g, x, y, 2, h - 1, c1);
      P(g, x + w - 2, y, 2, h - 1, c2);
      P(g, x + 1, y, 1, Math.floor(h * 0.55), opts.curtainL || '#fff8e4');
      P(g, x, y, w, 2, c2);
    }
    /* mullions */
    P(g, x + hw, y, 1, h, frame.beam || '#5a3a2c');
    P(g, x, y + hh, w, 1, frame.beam || '#5a3a2c');
    P(g, x + hw, y, 1, h, frame.beamL || '#8a5c3c');
    P(g, x, y + hh, w, 1, frame.beamL || '#8a5c3c');
    P(g, x + hw + 1, y + hh + 1, w - hw - 1, 1, frame.beamD || '#3a231c');
    /* reflections */
    P(g, x + 1, y + 1, 2, 1, gp.hi);
    P(g, x + 1, y + 2, 1, 1, gp.hi);
    P(g, x + hw + 2, y + 1, 1, 2, gp.light);
    P(g, x + 1, y + hh + 2, 1, 2, gp.light);
    P(g, x + w - 2, y + hh + 2, 1, 1, gp.hi);
    if (lit) {
      P(g, x + hw + 2, y + hh + 2, 2, 1, gp.hi);
      P(g, x + 2, y + 2, 1, 1, gp.hi);
    }
    if (opts.sill !== false) {
      P(g, x - 3, y + h + 2, w + 6, 2, frame.beamL || frame.light || '#8a5c3c');
      P(g, x - 3, y + h + 4, w + 6, 1, fOut);
    }
    if (opts.bars) {
      P(g, x + Math.floor(w / 3), y, 1, h, IRON.dark);
      P(g, x + Math.floor(w * 2 / 3), y, 1, h, IRON.dark);
      P(g, x, y + Math.floor(h / 2), w, 1, IRON.dark);
    }
  }

  function fillArch(g, cx, top, bottom, halfW, color) {
    var r = halfW, spring = top + r;
    for (var y = top; y <= bottom; y++) {
      var half;
      if (y < spring) {
        var dy = spring - y;
        half = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)));
      } else half = halfW;
      if (half > 0) P(g, cx - half, y, half * 2 + 1, 1, color);
    }
  }

  function drawDoor(g, cx, bottom, halfW, height, pal, opts) {
    opts = opts || {};
    var arched = !!opts.arch;
    var top = bottom - height + 1;
    var spring = top + halfW;
    var r = halfW;
    var frame = opts.frame || pal.frame || pal;
    var fOut = frame.out || frame.outline || '#241722';
    var fBeam = frame.beam || frame.base || '#5a3a2c';
    var fL = frame.beamL || frame.light || '#8a5c3c';
    var fD = frame.beamD || frame.dark || '#3a231c';
    /* frame */
    if (arched) {
      fillArch(g, cx, top - 3, bottom, halfW + 3, fOut);
      fillArch(g, cx, top - 1, bottom, halfW + 2, fBeam);
      fillArch(g, cx, top, bottom, halfW + 1, fOut);
      /* frame highlight */
      for (var fy = top - 1; fy <= bottom; fy++) {
        var fh = Math.floor(Math.sqrt(Math.max(0, (halfW + 2) * (halfW + 2) - Math.pow(Math.max(0, Math.min(halfW + 2, spring - fy)), 2))));
        if (fy < spring) {
          P(g, cx - fh, fy, 1, 1, fL);
          P(g, cx + fh, fy, 1, 1, fD);
        } else if (fy < bottom) {
          P(g, cx - halfW - 2, fy, 1, 1, fL);
          P(g, cx + halfW + 2, fy, 1, 1, fD);
        }
      }
    } else {
      P(g, cx - halfW - 3, top - 3, halfW * 2 + 7, height + 3, fOut);
      P(g, cx - halfW - 2, top - 2, halfW * 2 + 5, height + 2, fBeam);
      P(g, cx - halfW - 2, top - 2, halfW * 2 + 5, 1, fL);
      P(g, cx - halfW - 2, top - 2, 2, height + 2, fL);
      P(g, cx + halfW, top - 1, 1, height + 1, fD);
      P(g, cx - halfW - 2, top - 3, halfW * 2 + 5, 1, fD);
      /* lintel corners */
      P(g, cx - halfW - 3, top - 1, 1, 1, fL);
      P(g, cx + halfW + 2, top - 1, 1, 1, fD);
    }
    /* dark opening */
    if (arched) fillArch(g, cx, top, bottom, halfW, '#101828');
    else P(g, cx - halfW, top, halfW * 2 + 1, height, '#101828');
    /* plank columns */
    var cols = opts.cols || ['#6a4029', '#7a4a2c', '#5c3623', '#835232', '#64402a'];
    for (var dx = -halfW; dx <= halfW; dx++) {
      var y0;
      if (arched) {
        y0 = spring - Math.floor(Math.sqrt(Math.max(0, r * r - dx * dx)));
      } else y0 = top;
      var c = cols[(dx + halfW + cols.length * 4) % cols.length];
      P(g, cx + dx, y0, 1, bottom - y0 + 1, c);
      if ((dx + halfW) % 2 === 0) P(g, cx + dx, y0 + 1, 1, Math.max(1, bottom - y0 - 1), mixHex(c, '#ffdca0', 0.2));
      if (dx === -halfW || dx === halfW) P(g, cx + dx, y0, 1, bottom - y0 + 1, '#2a1a22');
    }
    /* upper glow/shadow strip inside opening */
    if (arched) {
      for (var ax = -halfW + 1; ax <= halfW - 1; ax++) {
        var ay = spring - Math.floor(Math.sqrt(Math.max(0, r * r - ax * ax)));
        P(g, cx + ax, ay, 1, 1, mixHex(cols[(ax + halfW) % cols.length], '#1a1020', 0.32));
      }
    } else {
      P(g, cx - halfW + 1, top, halfW * 2 - 1, 1, '#2a1a22');
    }
    /* door details */
    if (opts.bands && opts.bands.length) {
      for (var bi = 0; bi < opts.bands.length; bi++) {
        var by = top + opts.bands[bi];
        if (by < top + 2 || by > bottom - 2) continue;
        P(g, cx - halfW + 1, by, halfW * 2 - 1, 2, IRON.dark);
        P(g, cx - halfW + 1, by, halfW * 2 - 1, 1, IRON.light);
        for (var rx = cx - halfW + 2; rx <= cx + halfW - 2; rx += 4) P(g, rx, by, 1, 1, '#dbe4ec');
      }
    }
    if (opts.brace) {
      var braceCol = opts.braceColor || IRON.dark;
      var braceHi = opts.braceHi || IRON.light;
      if (opts.double) {
        linePx(g, cx - halfW + 2, top + 3, cx - 2, bottom - 2, braceCol);
        linePx(g, cx - 2, top + 3, cx - halfW + 2, bottom - 2, braceCol);
        linePx(g, cx - halfW + 2, top + 4, cx - 2, bottom - 1, braceHi);
        linePx(g, cx - 1, top + 4, cx - halfW + 3, bottom - 1, braceHi);
        linePx(g, cx + 2, top + 3, cx + halfW - 2, bottom - 2, braceCol);
        linePx(g, cx + halfW - 2, top + 3, cx + 2, bottom - 2, braceCol);
        linePx(g, cx + 2, top + 4, cx + halfW - 2, bottom - 1, braceHi);
        linePx(g, cx + halfW - 3, top + 4, cx + 3, bottom - 1, braceHi);
      } else {
        linePx(g, cx - halfW + 2, top + 3, cx + halfW - 2, bottom - 2, braceCol);
        linePx(g, cx + halfW - 2, top + 3, cx - halfW + 2, bottom - 2, braceCol);
      }
    }
    if (opts.double) {
      P(g, cx - 1, top + 1, 2, bottom - top, '#241720');
      P(g, cx, top + 1, 1, bottom - top, '#0f111b');
    }
    if (opts.panels) {
      P(g, cx - halfW + 3, bottom - 8, halfW - 3, 5, '#3a2118');
      P(g, cx + 3, bottom - 8, halfW - 3, 5, '#3a2118');
      P(g, cx - halfW + 4, bottom - 7, halfW - 5, 3, '#8a5a36');
      P(g, cx + 4, bottom - 7, halfW - 5, 3, '#8a5a36');
      P(g, cx - halfW + 4, bottom - 7, halfW - 5, 1, '#c98b55');
      P(g, cx + 4, bottom - 7, halfW - 5, 1, '#c98b55');
    }
    if (opts.window) {
      var win = opts.window;
      var wx = cx - Math.floor(win.w / 2), wy = top + (win.y || 4);
      var gp = glassPalette(!!win.lit, win.kind || 'warm');
      P(g, wx - 1, wy - 1, win.w + 2, win.h + 2, '#1b1418');
      P(g, wx, wy, win.w, win.h, gp.main);
      P(g, wx, wy, win.w, 1, gp.light);
      P(g, wx, wy, 1, win.h, gp.light);
      P(g, wx + Math.floor(win.w / 2), wy, 1, win.h, '#3a2118');
      P(g, wx, wy + Math.floor(win.h / 2), win.w, 1, '#3a2118');
      P(g, wx + 1, wy + 1, 2, 1, gp.hi);
      if (win.lit) P(g, wx + 2, wy + 2, 1, 2, gp.hi);
    }
    if (opts.roundWindow) {
      var rw = opts.roundWindow;
      var rcy = top + (rw.y || 6);
      discPx(g, cx, rcy, rw.r + 1, '#1b1418');
      discPx(g, cx, rcy, rw.r, glassPalette(!!rw.lit, rw.kind || 'warm').main);
      var rgp = glassPalette(!!rw.lit, rw.kind || 'warm');
      discPx(g, cx, rcy, Math.max(1, rw.r - 2), rgp.light);
      P(g, cx, rcy - rw.r, 1, rw.r * 2 + 1, '#3a2118');
      P(g, cx - rw.r, rcy, rw.r * 2 + 1, 1, '#3a2118');
    }
    if (opts.ring || opts.knob || opts.handle) {
      var hx, hy;
      if (opts.handle === 'rope') {
        P(g, cx + halfW - 4, top + height - 10, 1, 7, WOOD.rope);
        P(g, cx + halfW - 5, top + height - 5, 4, 2, WOOD.ropeD);
        P(g, cx + halfW - 4, top + height - 5, 2, 1, WOOD.rope);
      } else if (opts.handle === 'double') {
        discPx(g, cx - 4, top + Math.floor(height * 0.55), 1, '#ffd05a');
        discPx(g, cx + 4, top + Math.floor(height * 0.55), 1, '#ffd05a');
        P(g, cx - 4, top + Math.floor(height * 0.55), 1, 1, '#fff4bf');
        P(g, cx + 4, top + Math.floor(height * 0.55), 1, 1, '#fff4bf');
      } else {
        hx = cx + halfW - 4;
        hy = top + Math.floor(height * 0.58);
        P(g, hx - 1, hy - 1, 4, 5, '#1f1a1c');
        discPx(g, hx, hy + 1, 2, '#d9a43c');
        discPx(g, hx, hy + 1, 1, '#fff0a0');
        P(g, hx, hy + 2, 1, 1, '#7a4a1c');
      }
    }
    if (opts.hinges) {
      P(g, cx - halfW + 1, top + 4, 4, 2, IRON.dark);
      P(g, cx - halfW + 1, top + 4, 4, 1, IRON.light);
      P(g, cx - halfW + 1, bottom - 7, 4, 2, IRON.dark);
      P(g, cx - halfW + 1, bottom - 7, 4, 1, IRON.light);
    }
    /* threshold */
    if (opts.step !== false) {
      var sp = opts.stepPal || { base: '#c9bfa4', light: '#e8dec2', hi: '#f8f0d8', outline: '#2b2535' };
      drawStep(g, cx, bottom + 1, opts.stepHalf || halfW + 4, sp);
    }
  }

  function archWindow(g, cx, yTop, yBot, halfW, lit, kind, frame, opts) {
    opts = opts || {};
    var gp = glassPalette(lit, kind);
    var fOut = frame.out || frame.outline || '#241722';
    var fB = frame.beam || frame.base || '#5a3a2c';
    var fL = frame.beamL || frame.light || '#8a5c3c';
    var fD = frame.beamD || frame.dark || '#3a231c';
    fillArch(g, cx, yTop - 2, yBot + 1, halfW + 2, fOut);
    fillArch(g, cx, yTop - 1, yBot, halfW + 1, fB);
    fillArch(g, cx, yTop, yBot, halfW, gp.deep);
    var r = halfW, spring = yTop + r;
    /* glazing panes */
    for (var dx = -halfW; dx <= halfW; dx++) {
      var y0 = spring - Math.floor(Math.sqrt(Math.max(0, r * r - dx * dx)));
      var col = dx < 0 ? gp.main : (dx === 0 ? mixHex(gp.main, gp.light, 0.4) : gp.dark);
      if (kind === 'saint') {
        var sx = dx + halfW;
        if (sx % 4 === 0) col = gp.light;
        else if (sx % 4 === 1) col = dx < 0 ? '#d94a6a' : '#58c8d4';
        else if (sx % 4 === 2) col = gp.main;
      }
      P(g, cx + dx, y0, 1, yBot - y0 + 1, col);
      if (dx <= 0) P(g, cx + dx, y0, 1, Math.max(1, Math.floor((yBot - y0) * 0.45)), gp.light);
    }
    /* lower dark band */
    P(g, cx - halfW, yBot - 1, halfW * 2 + 1, 1, gp.deep);
    /* tracery */
    P(g, cx, yTop, 1, yBot - yTop + 1, fB);
    P(g, cx - halfW, spring, halfW * 2 + 1, 1, fB);
    P(g, cx - halfW, yBot, halfW * 2 + 1, 2, fL);
    P(g, cx - halfW, yBot + 2, halfW * 2 + 1, 1, fOut);
    P(g, cx, yTop, 1, Math.max(1, r), fL);
    P(g, cx - 2, yBot - Math.floor((yBot - spring) / 2), 5, 1, fB);
    /* highlight along arch frame */
    P(g, cx - Math.round(halfW * 0.7), yTop + 1, 1, 2, fL);
    if (lit) {
      P(g, cx - Math.floor(halfW * 0.5), spring + 1, 2, 2, gp.hi);
      P(g, cx + 1, spring + 3, 1, 2, gp.hi);
    }
    if (opts.cap) {
      P(g, cx - halfW - 3, yBot + 2, halfW * 6 + 7, 2, fB);
      P(g, cx - halfW - 3, yBot + 2, halfW * 6 + 7, 1, fL);
    }
  }

  function roundWindow(g, cx, cy, r, lit, kind, frame) {
    var gp = glassPalette(lit, kind);
    var fOut = frame.out || frame.outline || '#241722';
    var fB = frame.beam || frame.base || '#5a3a2c';
    var fL = frame.beamL || frame.light || '#8a5c3c';
    var fD = frame.beamD || frame.dark || '#3a231c';
    discPx(g, cx, cy, r + 2, fOut);
    discPx(g, cx, cy, r + 1, fB);
    P(g, cx - r, cy - r - 1, Math.max(2, r), 1, fL);
    P(g, cx + 1, cy + r + 1, Math.max(2, r), 1, fD);
    discPx(g, cx, cy, r, gp.deep);
    discPx(g, cx, cy, r - 1, gp.main);
    discPx(g, cx - 1, cy - 1, Math.max(1, r - 2), gp.light);
    discPx(g, cx + 1, cy + 1, Math.max(1, r - 2), gp.dark);
    /* cross mullions */
    P(g, cx, cy - r, 1, r * 2 + 1, fB);
    P(g, cx - r, cy, r * 2 + 1, 1, fB);
    /* glint */
    P(g, cx - Math.max(1, r - 2), cy - Math.max(1, r - 2), 2, 1, gp.hi);
    P(g, cx - Math.max(1, r - 2), cy - Math.max(1, r - 2) + 1, 1, 1, gp.hi);
    if (lit) P(g, cx + 1, cy + 1, 2, 1, gp.hi);
  }

  function flowerBox(g, x, y, w, lit, palette) {
    /* x,y = left/top of the wooden box; flowers pop up above it */
    var cols = palette || (lit
      ? ['#ff8fb0', '#fff3d4', '#c4a6ff', '#ffe06a', '#ff7a9c']
      : ['#ff7a9c', '#ffe06a', '#fff8e8', '#ff8f6e', '#e5d4ff']);
    P(g, x, y, w, 4, '#3a2118');
    P(g, x + 1, y, w - 2, 2, '#8a5a36');
    P(g, x + 1, y, w - 2, 1, '#c98b55');
    P(g, x, y + 3, w, 1, '#231318');
    P(g, x + 1, y - 1, w - 2, 1, '#2f8a52');
    for (var i = x + 1; i < x + w - 1; i += 3) {
      var v = hash(i, y, 19);
      P(g, i, y - 1, 2, 2, v < 0.5 ? '#3f9c56' : '#57b96a');
      if (v < 0.45) P(g, i, y - 2, 1, 1, '#78cf6e');
      var fc = cols[Math.floor(v * cols.length) % cols.length];
      P(g, i + 1, y - 3 - (Math.floor(v * 3) % 2), 2, 2, fc);
      P(g, i + 1, y - 3 - (Math.floor(v * 3) % 2), 1, 1, '#fff6dc');
    }
  }

  function shutter(g, x, y, w, h, base, light, dark) {
    P(g, x, y, w, h, '#241722');
    P(g, x + 1, y + 1, w - 2, h - 2, base);
    P(g, x + 1, y + 1, 1, h - 2, light);
    P(g, x + w - 2, y + 1, 1, h - 2, dark);
    for (var yy = y + 2; yy < y + h - 2; yy += 2) P(g, x + 2, yy, w - 3, 1, dark);
    P(g, x + 1, y + 1, w - 2, 1, light);
  }

  function drawChimney(g, x, top, bottom, w, pal, opts) {
    opts = opts || {};
    P(g, x, top, w, bottom - top, pal.outline);
    P(g, x + 1, top + 2, w - 2, bottom - top - 2, pal.base);
    if (pal.style === 'brick') {
      for (var by = top + 4; by < bottom; by += 4) {
        P(g, x + 1, by, w - 2, 1, pal.mortar);
        var off = (Math.floor((by - top) / 4) % 2) ? 2 : 6;
        for (var bx = x + off; bx < x + w - 2; bx += 8) P(g, bx, by - 4, 1, 4, pal.mortar);
      }
    } else {
      for (var sy = top + 5; sy < bottom; sy += 5) {
        P(g, x + 1, sy, w - 2, 1, pal.mortar);
        var off2 = (Math.floor((sy - top) / 5) % 2) ? 3 : 6;
        for (var sx = x + off2; sx < x + w - 2; sx += 8) P(g, sx, sy - 5, 1, 5, pal.mortar);
      }
    }
    P(g, x + 2, top + 2, 2, bottom - top - 3, pal.light);
    P(g, x + w - 4, top + 2, 2, bottom - top - 3, pal.dark);
    P(g, x + 1, top + 2, 1, bottom - top - 2, pal.hi);
    /* soot cap */
    P(g, x - 2, top - 2, w + 4, 4, pal.outline);
    P(g, x - 1, top - 2, w + 2, 2, pal.light);
    P(g, x - 1, top, w + 2, 1, pal.dark);
    P(g, x, top + 2, w, 1, pal.mortar);
    P(g, x + 3, top + 4, Math.max(2, w - 6), 1, 'rgba(18,14,22,0.45)');
    if (opts.band) {
      P(g, x - 1, opts.band, w + 2, 3, IRON.outline);
      P(g, x, opts.band, w, 2, IRON.base);
      P(g, x, opts.band, w, 1, IRON.light);
      for (var rx = x + 2; rx < x + w - 1; rx += 4) P(g, rx, opts.band + 1, 1, 1, IRON.hi);
    }
  }

  function drawLantern(g, x, y, w, h, lit, tint) {
    var frame = tint || '#2c2a3c';
    var hi = '#8b93a8';
    /* bracket / top ring */
    P(g, x - 1, y - 2, w + 2, 2, frame);
    P(g, x - 1, y - 2, w + 2, 1, hi);
    P(g, x + Math.floor(w / 2) - 1, y - 4, 2, 2, frame);
    /* body */
    P(g, x, y, w, h, frame);
    P(g, x + 1, y + 1, w - 2, h - 2, lit ? '#ffe06a' : '#28456e');
    P(g, x + 1, y + 1, w - 2, 1, lit ? '#fff8d0' : '#3d5c85');
    P(g, x + Math.floor(w / 2), y + 1, 1, h - 2, frame);
    if (lit) {
      P(g, x + 1, y + 2, 1, Math.max(1, h - 4), '#fffbe0');
      P(g, x + 2, y + 2, 1, 2, '#fffbe0');
    }
    P(g, x - 1, y + h, w + 2, 2, frame);
    P(g, x, y + h, w, 1, hi);
  }

  /* ------------------------------------------------------------------ */
  /*  signs and pixel pictograms                                         */
  /* ------------------------------------------------------------------ */
  var SIGN_THEMES = {
    wood: { out: '#24161c', border: '#5a3520', board: '#c98b55', boardL: '#e8b77c', boardD: '#8a5a36', accent: '#ffe06a', ink: '#3a2118' },
    iron: { out: '#101522', border: '#1c2438', board: '#3d4a63', boardL: '#7085a0', boardD: '#26324a', accent: '#ffd05a', ink: '#ffe6a0' },
    green: { out: '#10241c', border: '#1c4a38', board: '#2f7a58', boardL: '#6bb88c', boardD: '#1d543e', accent: '#ffe884', ink: '#d8ffe8' },
    navy: { out: '#12182e', border: '#1b274c', board: '#2f4a7a', boardL: '#6484b4', boardD: '#1c2e52', accent: '#ffd05a', ink: '#fff0c4' },
    teal: { out: '#10232d', border: '#1f4454', board: '#2f7f88', boardL: '#6cc0bc', boardD: '#1f5a66', accent: '#ffd05a', ink: '#d8fbf2' },
    market: { out: '#2a1618', border: '#7a332e', board: '#f1dfb2', boardL: '#fff6d8', boardD: '#c9a878', accent: '#d94a42', ink: '#5a2a22' }
  };

  function drawIcon(g, icon, x, y, theme, lit) {
    var O = '#1c1420';
    var A = theme.accent || '#ffe06a';
    var I = theme.ink || '#3a2118';
    function p(dx, dy, w, h, c) { P(g, x + dx, y + dy, w, h, c); }
    function d(cx, cy, r, c) { discPx(g, x + cx, y + cy, r, c); }
    switch (icon) {
      case 'bed':
        p(0, 2, 2, 8, '#3a2118'); p(0, 1, 4, 2, '#5a3520'); p(0, 1, 2, 1, '#c98b55');
        p(2, 5, 8, 3, '#f6ecd0'); p(2, 5, 8, 1, '#fffbe8');
        p(2, 3, 3, 2, '#ffffff'); p(2, 4, 3, 1, '#d9d0b8');
        p(5, 4, 5, 4, '#d9543e'); p(5, 4, 5, 1, '#ff8f6e'); p(6, 5, 1, 2, '#a83a2e');
        p(10, 5, 2, 5, '#3a2118'); p(1, 8, 2, 2, '#2a1712'); p(10, 8, 2, 2, '#2a1712');
        p(0, 0, 2, 1, '#ffe06a');
        break;
      case 'mug':
        p(1, 1, 8, 10, O); p(2, 2, 6, 8, '#e8a33a');
        p(2, 3, 2, 6, '#ffd06a'); p(7, 3, 1, 6, '#b86a22');
        p(1, 0, 8, 3, O); p(2, 0, 6, 2, '#fff6dc'); p(3, 0, 4, 1, '#ffffff'); p(1, 3, 8, 1, '#d9c8a0');
        p(9, 3, 2, 5, O); p(10, 4, 1, 3, theme.board || '#c98b55');
        p(2, 9, 6, 1, '#b86a22'); p(3, 4, 1, 2, '#fff0b0');
        break;
      case 'flask':
        p(4, 0, 5, 1, O); p(5, 1, 3, 3, O);
        p(5, 1, 2, 3, '#d8fbf2');
        d(6, 7, 5, O); d(6, 7, 4, '#bff2e0');
        d(6, 8, 3, '#4fa878'); d(6, 9, 2, '#7fe0a0');
        p(5, 5, 1, 4, '#f4fff8'); p(3, 6, 1, 1, '#ffffff');
        p(7, 7, 1, 1, '#d8ffe8'); p(6, 9, 1, 1, '#ffe884');
        p(1, 2, 2, 1, '#7fe08a'); p(0, 3, 2, 2, '#4fae5e'); p(2, 3, 1, 1, '#7fe08a');
        p(9, 3, 2, 1, '#7fe08a'); p(10, 2, 1, 1, '#4fae5e');
        break;
      case 'anvil':
        p(1, 2, 9, 3, '#161a26'); p(0, 3, 2, 2, '#161a26');
        p(2, 2, 7, 2, '#b9c4d8'); p(2, 2, 5, 1, '#f4f8ff'); p(0, 3, 2, 1, '#dbe4f0');
        p(4, 5, 4, 2, '#3a4054'); p(4, 4, 4, 1, '#6d7b95');
        p(2, 7, 8, 2, '#161a26'); p(3, 7, 6, 1, '#aebbd0'); p(1, 9, 10, 2, '#161a26'); p(2, 9, 8, 1, '#76839c');
        p(8, 2, 1, 1, '#fff6d0'); p(3, 3, 1, 1, '#ffffff');
        break;
      case 'sun':
        p(5, 0, 2, 2, A); p(5, 10, 2, 2, A); p(0, 5, 2, 2, A); p(10, 5, 2, 2, A);
        p(1, 1, 2, 2, '#ffd05a'); p(9, 1, 2, 2, '#ffd05a'); p(1, 9, 2, 2, '#ffd05a'); p(9, 9, 2, 2, '#ffd05a');
        d(6, 6, 5, O); d(6, 6, 4, '#ffd05a'); d(6, 6, 3, '#ffe884');
        d(5, 5, 1, '#fffbe0'); p(7, 7, 1, 1, '#e6a63a');
        break;
      case 'book':
        p(0, 2, 12, 9, O); p(1, 3, 4, 7, '#fff2cc'); p(7, 3, 4, 7, '#fff2cc');
        p(2, 3, 3, 1, '#ffffff'); p(7, 3, 3, 1, '#ffffff');
        p(1, 9, 4, 1, '#d4bc90'); p(7, 9, 4, 1, '#d4bc90');
        p(5, 2, 2, 9, O); p(5, 3, 1, 8, '#c98b55');
        p(2, 5, 2, 1, '#8a6a4a'); p(2, 7, 2, 1, '#8a6a4a'); p(8, 5, 2, 1, '#8a6a4a'); p(8, 7, 2, 1, '#8a6a4a');
        p(8, 1, 2, 3, '#d94a42'); p(8, 4, 2, 1, '#a8322e'); p(9, 1, 1, 1, '#ff8f7a');
        p(0, 3, 1, 7, '#c98b55'); p(11, 3, 1, 7, '#8a5a36');
        break;
      case 'crate':
        p(1, 1, 10, 10, O); p(2, 2, 8, 8, '#cf955c');
        p(2, 2, 8, 1, '#f2c482'); p(2, 2, 1, 8, '#e8b77c'); p(9, 2, 1, 8, '#9a6a3c');
        p(2, 5, 8, 1, '#8a5a36'); p(5, 2, 1, 8, '#8a5a36');
        linePx(g, x + 2, y + 2, x + 9, y + 9, '#5a3520');
        linePx(g, x + 9, y + 2, x + 2, y + 9, '#5a3520');
        linePx(g, x + 3, y + 2, x + 9, y + 8, '#d5a66c');
        p(2, 2, 1, 1, '#ffe06a'); p(9, 2, 1, 1, '#ffe06a'); p(2, 9, 1, 1, '#ffe06a'); p(9, 9, 1, 1, '#ffe06a');
        break;
      case 'fish':
        p(2, 3, 5, 1, O); p(1, 4, 7, 4, O); p(2, 8, 5, 1, O);
        p(2, 4, 6, 4, '#63c2b4'); p(2, 4, 5, 1, '#b8f0e2'); p(2, 7, 5, 1, '#d8fbf2');
        p(4, 6, 3, 1, '#2f8f8f');
        p(8, 4, 1, 3, O); p(9, 3, 1, 5, O); p(10, 2, 1, 7, O);
        p(8, 5, 1, 2, '#3aa6a0'); p(9, 4, 1, 3, '#63c2b4'); p(10, 3, 1, 5, '#2f8f8f');
        p(8, 4, 1, 1, '#ffd05a'); p(9, 7, 2, 1, '#ffd05a');
        p(3, 5, 1, 1, '#12222e'); p(1, 5, 1, 1, '#12222e'); p(2, 6, 1, 1, '#ff9a8a');
        p(5, 2, 2, 1, '#2f8f8f'); p(5, 9, 2, 1, '#2f8f8f');
        break;
      case 'flower':
        p(5, 5, 2, 6, '#2f7a48'); p(6, 6, 1, 4, '#57b96a');
        p(3, 7, 2, 1, '#3f9c56'); p(2, 6, 2, 1, '#57b96a'); p(8, 6, 2, 1, '#3f9c56'); p(9, 7, 1, 1, '#57b96a');
        d(6, 4, 4, O); d(6, 4, 3, '#ffd0dc'); d(6, 4, 2, '#ff7a9c'); d(6, 4, 1, '#ffe06a');
        p(3, 2, 2, 2, '#ff7a9c'); p(8, 2, 2, 2, '#ff7a9c'); p(5, 0, 2, 2, '#ff7a9c'); p(5, 6, 2, 1, '#ff7a9c');
        p(5, 2, 1, 1, '#fff0b0');
        p(3, 10, 6, 2, O); p(4, 10, 4, 1, '#c96a3e'); p(3, 9, 6, 1, '#8a4a2c');
        break;
      case 'coin':
        d(6, 6, 5, O); d(6, 6, 4, '#d9a43c'); d(6, 6, 3, '#ffe06a');
        p(4, 4, 2, 1, '#fff8c4'); p(4, 5, 1, 1, '#fff8c4');
        p(5, 4, 2, 5, '#b86a22'); p(4, 6, 4, 2, '#b86a22'); p(5, 5, 1, 1, '#fff0a0');
        p(7, 8, 1, 1, '#b86a22'); p(3, 8, 1, 1, '#b86a22');
        break;
      case 'anchor':
        p(5, 1, 2, 9, O); p(6, 2, 1, 8, '#c9d4dc'); p(5, 1, 2, 2, O); p(6, 1, 1, 1, theme.board || '#2f7a58');
        p(3, 3, 6, 2, O); p(3, 3, 6, 1, '#c9d4dc'); p(1, 7, 2, 2, O); p(9, 7, 2, 2, O);
        p(0, 5, 2, 3, '#c9d4dc'); p(10, 5, 2, 3, '#c9d4dc'); p(1, 9, 3, 2, '#c9d4dc'); p(8, 9, 3, 2, '#c9d4dc');
        p(2, 9, 2, 1, '#8a97a8'); p(8, 9, 2, 1, '#8a97a8'); p(5, 10, 2, 1, '#8a97a8');
        break;
      case 'leaf':
        p(2, 2, 7, 7, O); p(3, 3, 5, 5, '#4fae5e'); p(3, 3, 4, 1, '#8fe08a'); p(3, 3, 1, 4, '#8fe08a');
        linePx(g, x + 2, y + 10, x + 9, y + 3, '#2a6b3a');
        linePx(g, x + 3, y + 6, x + 6, y + 6, '#2a6b3a');
        p(9, 9, 2, 2, '#c98b55');
        break;
      case 'star':
        p(5, 0, 2, 3, A); p(5, 9, 2, 3, A); p(0, 5, 3, 2, A); p(9, 5, 3, 2, A);
        p(2, 2, 2, 2, '#ffd05a'); p(8, 2, 2, 2, '#ffd05a'); p(2, 8, 2, 2, '#ffd05a'); p(8, 8, 2, 2, '#ffd05a');
        p(4, 3, 4, 6, A); p(3, 4, 6, 4, A); p(4, 4, 4, 4, '#ffe884'); p(5, 5, 2, 2, '#fffbe0');
        break;
      case 'bread':
        p(1, 4, 10, 6, O); p(2, 5, 8, 4, '#d99a52'); p(2, 5, 8, 1, '#f4c87c'); p(2, 8, 8, 1, '#a86a34');
        p(4, 3, 2, 2, '#d99a52'); p(7, 3, 2, 2, '#d99a52'); p(4, 6, 1, 2, '#a86a34'); p(7, 6, 1, 2, '#a86a34');
        p(0, 5, 1, 3, '#b8783c'); p(11, 5, 1, 3, '#b8783c');
        break;
      case 'key':
        d(3, 5, 3, O); d(3, 5, 2, A); d(3, 5, 1, theme.board || '#c98b55');
        p(5, 4, 6, 2, O); p(6, 5, 4, 1, '#ffe884'); p(8, 6, 1, 2, '#ffe884'); p(10, 6, 1, 3, '#ffe884');
        break;
      case 'shield':
        p(1, 1, 10, 2, O); p(1, 3, 10, 4, O); p(2, 7, 8, 2, O); p(4, 9, 4, 2, O);
        p(2, 2, 8, 2, '#c9d4dc'); p(2, 4, 8, 3, '#6d7b95'); p(3, 7, 6, 2, '#3e465c'); p(5, 9, 2, 1, '#3e465c');
        p(5, 2, 2, 6, '#ffd05a'); p(4, 4, 4, 2, '#ffd05a'); p(3, 2, 1, 4, '#ffffff');
        break;
      case 'wheel':
        d(6, 6, 5, O); d(6, 6, 4, '#b98b58'); d(6, 6, 3, O); d(6, 6, 2, theme.board || '#2f7f88');
        p(5, 1, 2, 10, '#e8b77c'); p(1, 5, 10, 2, '#e8b77c'); p(5, 5, 2, 2, '#ffe06a');
        p(2, 2, 1, 1, '#e8b77c'); p(9, 2, 1, 1, '#e8b77c'); p(2, 9, 1, 1, '#8a5a36'); p(9, 9, 1, 1, '#8a5a36');
        break;
      default:
        p(2, 2, 8, 8, O); p(3, 3, 6, 6, A); p(4, 4, 4, 4, '#fffbe0'); p(5, 5, 2, 2, I);
    }
  }

  function drawSignBoard(g, bx, by, icon, themeKey, lit) {
    var th = SIGN_THEMES[themeKey] || SIGN_THEMES.wood;
    /* soft drop shadow */
    P(g, bx + 1, by + 1, 18, 18, 'rgba(10,14,26,0.24)');
    /* cut-corner silhouette (18 x 18) */
    P(g, bx + 2, by, 14, 2, th.out);
    P(g, bx + 1, by + 1, 16, 1, th.out);
    P(g, bx, by + 2, 18, 14, th.out);
    P(g, bx + 1, by + 16, 16, 1, th.out);
    P(g, bx + 2, by + 17, 14, 1, th.out);
    /* border ring */
    P(g, bx + 3, by + 1, 12, 1, th.border);
    P(g, bx + 2, by + 2, 14, 1, th.border);
    P(g, bx + 1, by + 3, 16, 1, th.border);
    P(g, bx + 1, by + 4, 16, 10, th.border);
    P(g, bx + 2, by + 14, 14, 1, th.border);
    P(g, bx + 3, by + 15, 12, 1, th.border);
    P(g, bx + 2, by + 16, 14, 1, th.border);
    P(g, bx + 3, by + 1, 12, 1, th.boardL);
    P(g, bx + 2, by + 2, 3, 1, th.boardL);
    P(g, bx + 1, by + 3, 2, 8, th.boardL);
    P(g, bx + 16, by + 4, 1, 10, th.boardD);
    P(g, bx + 3, by + 15, 12, 1, th.boardD);
    /* field */
    P(g, bx + 3, by + 3, 12, 12, th.board);
    P(g, bx + 3, by + 3, 12, 1, th.boardL);
    P(g, bx + 3, by + 3, 1, 12, th.boardL);
    P(g, bx + 14, by + 4, 1, 11, th.boardD);
    P(g, bx + 4, by + 14, 10, 1, th.boardD);
    /* corner studs */
    P(g, bx + 2, by + 2, 1, 1, th.accent);
    P(g, bx + 15, by + 2, 1, 1, th.accent);
    P(g, bx + 2, by + 15, 1, 1, th.accent);
    P(g, bx + 15, by + 15, 1, 1, th.accent);
    drawIcon(g, icon, bx + 3, by + 3, th, lit);
    if (lit) {
      P(g, bx + 4, by + 4, 1, 1, '#fffbe8');
      P(g, bx + 13, by + 13, 2, 1, 'rgba(255,248,208,0.65)');
      P(g, bx + 15, by + 12, 1, 1, 'rgba(255,240,176,0.5)');
    }
  }

  function hangingSign(g, spec, side, by, icon, themeKey, lit, attachX) {
    var artW = spec.artW;
    var bx = side === 'left' ? 1 : artW - 20;
    var armY = by - 5;
    var armCol = '#3a251c', armL = '#8a5c3c', armD = '#24161c';
    /* wall plate / attachment */
    P(g, attachX - 1, armY - 3, 3, 9, armCol);
    P(g, attachX - 1, armY - 3, 3, 1, armL);
    P(g, attachX + 1, armY - 2, 1, 7, armD);
    /* arm */
    var armX0 = Math.min(attachX, side === 'left' ? bx + 13 : bx + 5);
    var armX1 = Math.max(attachX, side === 'left' ? bx + 13 : bx + 5);
    P(g, armX0, armY, armX1 - armX0 + 1, 2, armCol);
    P(g, armX0, armY, armX1 - armX0 + 1, 1, armL);
    P(g, armX0, armY + 2, armX1 - armX0 + 1, 1, armD);
    /* diagonal brace */
    if (side === 'left') {
      linePx(g, attachX, armY + 1, attachX - 6, armY + 6, armCol);
      linePx(g, attachX, armY + 2, attachX - 5, armY + 6, armD);
    } else {
      linePx(g, attachX, armY + 1, attachX + 6, armY + 6, armCol);
      linePx(g, attachX, armY + 2, attachX + 5, armY + 6, armD);
    }
    /* chain links to the board */
    var ch1 = bx + 5, ch2 = bx + 12;
    for (var cy = armY + 2; cy < by; cy++) {
      var linkA = ((cy - armY) % 2) === 0;
      P(g, ch1, cy, 1, 1, linkA ? '#d9b25c' : '#7a623c');
      P(g, ch2, cy, 1, 1, linkA ? '#d9b25c' : '#7a623c');
    }
    /* little hanging ring mounts */
    P(g, ch1 - 1, by, 3, 1, '#24161c');
    P(g, ch2 - 1, by, 3, 1, '#24161c');
    drawSignBoard(g, bx, by, icon, themeKey, lit);
  }

  /* ------------------------------------------------------------------ */
  /*  ambient metadata & animation                                       */
  /* ------------------------------------------------------------------ */
  function drawSmokeAt(g, x, y, t, seed, rise, heavy) {
    var count = heavy ? 5 : 3;
    for (var i = 0; i < count; i++) {
      var ph = ((t * (heavy ? 0.46 : 0.34) + i / count + (seed || 0) * 0.13) % 1 + 1) % 1;
      var px = Math.round(x + Math.sin(ph * 5 + i * 2 + (seed || 0)) * (heavy ? 3 : 2) + ph * (heavy ? 7 : 5));
      var py = Math.round(y - ph * (rise || 12));
      if (py < 0) continue;
      var size = heavy ? (ph < 0.3 ? 4 : (ph < 0.65 ? 3 : 2)) : (ph < 0.35 ? 3 : (ph < 0.7 ? 2 : 1));
      if (ph < 0.86) {
        P(g, px, py, size + 1, size, ph < 0.5 ? (heavy ? '#c2ccd8' : '#dfe6f0') : '#aab8cc');
        if (ph < 0.35) P(g, px, py, size, 1, '#ffffff');
        if (heavy && ph < 0.5) P(g, px + 1, py + size - 1, size, 1, '#8795aa');
      }
    }
  }
  function drawAmbientLantern(g, l, t, idx) {
    var x = l.x, y = l.y, w = l.w || 5, h = l.h || 9;
    var pulse = 0.5 + 0.5 * Math.sin(t * 4.2 + idx * 1.7 + x * 0.11);
    var fx = x + 1 + (pulse > 0.65 ? 1 : 0);
    var fy = y + 2 + (pulse > 0.4 ? 0 : 1);
    P(g, fx, fy, 2, Math.max(2, h - 5), '#fff8d0');
    P(g, fx, fy, 1, 3, '#fffbe8');
    if (pulse > 0.35) {
      P(g, x - 2, y + 3, 2, 1, '#ffe884');
      P(g, x + w + 1, y + 4, 2, 1, '#ffe884');
      P(g, x + 1, y - 5, 1, 1, '#ffd05a');
      P(g, x + w - 1, y - 4, 1, 1, '#fff3b5');
    }
    if (pulse > 0.72) {
      P(g, x + 2, y - 6, 2, 1, '#fff3b5');
      P(g, x - 3, y + 6, 1, 1, '#ffd05a');
      P(g, x + w + 2, y + 7, 1, 1, '#fff3b5');
    }
  }
  function drawAmbientFlame(g, f, t, idx) {
    var x = f.x, y = f.y, w = f.w || 4, h = f.h || 5;
    var fl = Math.sin(t * 7 + idx * 2.1);
    var tip = fl > 0.2 ? 1 : 0;
    P(g, x + 1, y + 1, w - 2, h - 1, '#ffb636');
    P(g, x, y + Math.floor(h * 0.45), w, Math.max(2, h - 2), '#ffd35e');
    P(g, x + 1, y + tip, Math.max(1, w - 3), Math.max(2, h - 2), '#fff1a4');
    P(g, x + 1, y + 1 + tip, 1, 2, '#fffbe8');
    if (fl > 0.35) {
      P(g, x + Math.floor(w / 2), y - 2, 1, 2, '#ffb636');
      P(g, x - 1, y + 2, 1, 1, '#ffe884');
      P(g, x + w, y + 1, 1, 1, '#ffe884');
    }
  }
  function drawAmbientSparkles(g, s, t, idx) {
    var n = s.n || 8;
    for (var i = 0; i < n; i++) {
      var ph = (t * 0.9 + i * 0.37 + idx * 0.21) % 1;
      var px = s.x + Math.floor(hash(i, s.x, 91) * s.w);
      var py = s.y + Math.floor(hash(i, s.y, 92) * s.h) - Math.round(ph * 3);
      if ((Math.floor(t * 2.2 + i * 1.3) % 3) === 0) {
        P(g, px, py, 1, 1, s.color || '#fff3b5');
        if (ph < 0.5) { P(g, px - 1, py, 1, 1, s.color2 || '#ffd05a'); P(g, px + 1, py, 1, 1, s.color2 || '#ffd05a'); }
      }
    }
  }
  function drawAmbientForge(g, f, t) {
    var pulse = 0.5 + 0.5 * Math.sin(t * 3.4);
    var x = f.x, y = f.y, w = f.w, h = f.h;
    P(g, x + 2, y + h - 7, w - 4, 5, pulse > 0.5 ? '#ffbf5a' : '#ff9a3c');
    P(g, x + 4, y + h - 4, Math.max(2, w - 10), 2, '#fff0a0');
    P(g, x + Math.floor(w / 2) - 1, y + h - 9 - (pulse > 0.6 ? 1 : 0), 2, 4, '#ffd35e');
    P(g, x + Math.floor(w / 2) + 2, y + h - 10, 1, 2, '#ff8a2c');
    for (var i = 0; i < 4; i++) {
      var ph = (t * 1.05 + i * 0.27) % 1;
      var ex = x + 2 + Math.floor(hash(i, f.x, 71) * (w - 4));
      var ey = y + 1 - Math.round(ph * (h * 0.8));
      if (ey < y - 12) continue;
      P(g, ex, ey, 1, 1, ph < 0.4 ? '#fff3b5' : '#ffd05a');
      if (i % 2 === 0 && ph < 0.6) P(g, ex + 1, ey + 1, 1, 1, '#ff9a3c');
    }
  }
  function drawFlag(g, f, t, idx) {
    var x = f.x, y = f.y, w = f.w || 9, h = f.h || 4;
    var cols = f.colors || ['#d94a42', '#ffb15c'];
    for (var dx = 0; dx < w; dx++) {
      var wave = Math.round(Math.sin(t * 5.2 + dx * 0.75 + idx * 1.3) * (dx / w) * 1.6);
      var hh = Math.max(1, h - (dx > w - 3 ? 1 : 0));
      P(g, x + dx, y + wave, 1, hh, dx % 3 === 0 ? cols[1] : cols[0]);
      if (dx % 2 === 0) P(g, x + dx, y + wave, 1, 1, '#fff3d4');
      if (dx > 1 && hh > 1) P(g, x + dx, y + wave + hh - 1, 1, 1, cols[1]);
    }
    P(g, x, y, 1, 1, '#ffe06a');
  }
  function drawSteam(g, s, t, idx) {
    for (var i = 0; i < 4; i++) {
      var ph = ((t * 0.42 + i * 0.25 + idx * 0.11) % 1 + 1) % 1;
      var px = Math.round(s.x + Math.sin(ph * 5 + i * 2) * 2 + (ph - 0.5) * 2);
      var py = Math.round(s.y - ph * (s.rise || 11));
      if (py < 0 || ph > 0.88) continue;
      var sz = ph < 0.3 ? 3 : (ph < 0.65 ? 2 : 1);
      P(g, px, py, sz + 1, sz, ph < 0.5 ? '#f4f1e6' : '#d7d8dc');
      if (ph < 0.35) P(g, px, py, sz, 1, '#ffffff');
    }
  }
  function drawMotes(g, m, t, idx) {
    var n = m.n || 5;
    for (var i = 0; i < n; i++) {
      var bx = m.x + Math.floor(hash(i, m.x, 101) * m.w);
      var by = m.y + Math.floor(hash(i, m.y, 102) * m.h);
      var px = bx + Math.round(Math.sin(t * 1.3 + i * 1.7 + idx) * 3);
      var py = by + Math.round(Math.cos(t * 1.1 + i * 2.3 + idx) * 2);
      if ((Math.floor(t * 1.6 + i * 1.1) % 2) === 0) {
        P(g, px, py, 1, 1, i % 2 ? '#fff3a4' : '#c8ff9a');
        if (i % 3 === 0) P(g, px + 1, py - 1, 1, 1, '#ffe884');
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /*  building geometry / style layouts                                  */
  /* ------------------------------------------------------------------ */
  function makeSpec(b, style) {
    var w = clamp(Math.round(num(b.w, 5)), 3, 9);
    var h = clamp(Math.round(num(b.h, 4)), 2, 8);
    var d = b.door;
    var doorCol = (d && typeof d === 'object' && isFinite(Number(d.x))) ? Math.round(Number(d.x)) : Math.floor((w - 1) / 2);
    var doorRow = (d && typeof d === 'object' && isFinite(Number(d.y))) ? Math.round(Number(d.y)) : h - 1;
    doorCol = clamp(doorCol, 0, w - 1);
    doorRow = clamp(doorRow, 0, h - 1);
    var roofRaw = b.roof;
    if (roofRaw && typeof roofRaw === 'object') roofRaw = roofRaw.hex || roofRaw.color;
    var roofHex = normalizeHex(roofRaw, DEFAULT_ROOF[style]);
    var walls = (b.walls === 'stone' || b.walls === 'timber') ? b.walls : DEFAULT_WALLS[style];
    var signInfo = resolveSign(b.sign, style);
    var spec = {
      style: style, w: w, h: h, doorCol: doorCol, doorRow: doorRow,
      roofHex: roofHex, walls: walls,
      sign: signInfo.show ? signInfo.icon : null,
      signIcon: signInfo.icon,
      signShow: signInfo.show,
      signTheme: DEFAULT_THEME[style],
      artW: w * TS + SIDE * 2,
      artH: h * TS + TOP,
      FL: SIDE, FR: SIDE + w * TS, FT: TOP,
      FB: TOP + h * TS,
      cx: SIDE + (w * TS) / 2
    };
    spec.roofPal = makeRoofPal(roofHex);
    spec.amb = makeAmbient(spec);
    spec.cacheKey = [style, w, h, doorCol, doorRow, roofHex, walls, spec.sign ? spec.sign + ':' + signInfo.icon : 'nosign'].join('|');
    return spec;
  }

  function resolveSign(raw, style) {
    var def = DEFAULT_ICON[style] || 'coin';
    if (raw === false) return { show: false, icon: def };
    if (raw === undefined || raw === null || raw === true) return { show: true, icon: def };
    if (typeof raw === 'string') {
      var s = raw.trim().toLowerCase();
      if (!s || s === 'none' || s === 'off' || s === 'no' || s === 'false' || s === 'hidden') {
        return { show: false, icon: def };
      }
      return { show: true, icon: SIGN_ALIASES[s] || def };
    }
    if (typeof raw === 'object') {
      if (raw.show === false) return { show: false, icon: def };
      var k = String(raw.icon || raw.style || raw.kind || '').trim().toLowerCase();
      return { show: true, icon: SIGN_ALIASES[k] || def };
    }
    return { show: true, icon: def };
  }

  function makeAmbient(spec) {
    var cx = spec.cx, W = spec.FR - spec.FL, FB = spec.FB, FL = spec.FL, FR = spec.FR;
    var amb = { smoke: [], lanterns: [], flags: [], flames: [], sparks: [], forge: null, steam: [], motes: [], sparkles: [] };
    switch (spec.style) {
      case 'cottage': {
        var chimX = cx + Math.round(W * 0.24);
        amb.smoke.push({ x: chimX + 5, y: 6, rise: 9, seed: 1 });
        amb.lanterns.push({ x: cx - 18, y: 67, w: 5, h: 9 });
        amb.lanterns.push({ x: cx + 13, y: 67, w: 5, h: 9 });
        break;
      }
      case 'inn': {
        var innChim = cx + Math.round(W * 0.3);
        amb.smoke.push({ x: innChim + 6, y: 4, rise: 7, seed: 2 });
        amb.lanterns.push({ x: cx - 19, y: 66, w: 5, h: 9 });
        amb.lanterns.push({ x: cx + 14, y: 66, w: 5, h: 9 });
        break;
      }
      case 'apothecary': {
        amb.smoke.push({ x: cx + 26, y: 12, rise: 10, seed: 3 });
        amb.lanterns.push({ x: cx - 2, y: 60, w: 5, h: 8 });
        amb.motes.push({ x: cx - 34, y: 58, w: 20, h: 24, n: 4 });
        break;
      }
      case 'smith': {
        var smChim = cx - 38;
        amb.smoke.push({ x: smChim + 9, y: 4, rise: 7, seed: 4, heavy: true });
        amb.forge = { x: cx - 30, y: 64, w: 20, h: 21 };
        amb.lanterns.push({ x: cx - 2, y: 59, w: 5, h: 9 });
        amb.sparks.push({ x: smChim + 9, y: 4, w: 6, h: 14, n: 5 });
        break;
      }
      case 'temple': {
        amb.flames.push({ x: cx - 19, y: 69, w: 4, h: 5 });
        amb.flames.push({ x: cx + 16, y: 69, w: 4, h: 5 });
        amb.sparkles.push({ x: cx - 8, y: 26, w: 16, h: 14, n: 6, color: '#fff3b5', color2: '#ffd05a' });
        break;
      }
      case 'tavern': {
        var tavChim = cx - 28;
        amb.smoke.push({ x: tavChim + 5, y: 5, rise: 8, seed: 5 });
        amb.lanterns.push({ x: cx - 2, y: 59, w: 5, h: 9 });
        break;
      }
      case 'elder': {
        var eldChim = cx + 21;
        amb.smoke.push({ x: eldChim + 5, y: 8, rise: 7, seed: 6 });
        amb.lanterns.push({ x: FL + 7, y: 67, w: 5, h: 9 });
        amb.motes.push({ x: cx + 14, y: 56, w: 26, h: 28, n: 6 });
        break;
      }
      case 'warehouse': {
        amb.flags.push({ x: cx + 1, y: 2, w: 9, h: 4, colors: ['#d94a42', '#ffb15c'] });
        amb.lanterns.push({ x: FR - 6, y: 59, w: 5, h: 9 });
        break;
      }
      case 'fisher': {
        var fisChim = cx - 24;
        amb.smoke.push({ x: fisChim + 3, y: 14, rise: 10, seed: 7 });
        amb.flags.push({ x: cx + 1, y: 2, w: 9, h: 4, colors: ['#2f8f96', '#f4e4c0'] });
        amb.lanterns.push({ x: cx - 17, y: 67, w: 5, h: 9 });
        break;
      }
      case 'stall': {
        amb.lanterns.push({ x: 10, y: 59, w: 5, h: 9 });
        amb.lanterns.push({ x: spec.artW - 16, y: 59, w: 5, h: 9 });
        amb.steam.push({ x: cx + 20, y: 63, rise: 12, seed: 8 });
        break;
      }
    }
    return amb;
  }

  /* ------------------------------------------------------------------ */
  /*  common foreground bits                                             */
  /* ------------------------------------------------------------------ */
  function paintShadow(g, spec) {
    var x0 = spec.FL - 4, x1 = spec.FR + 4, y = spec.FB - 1;
    P(g, x0 + 5, y - 4, x1 - x0 - 10, 1, 'rgba(12,18,32,0.14)');
    P(g, x0 + 2, y - 3, x1 - x0 - 4, 2, 'rgba(12,18,32,0.2)');
    P(g, x0 + 4, y - 1, x1 - x0 - 8, 1, 'rgba(12,18,32,0.22)');
  }

  function grassTuft(g, x, y, flowers) {
    P(g, x, y, 5, 3, '#277a46');
    P(g, x + 1, y - 1, 2, 2, '#3f9c56');
    P(g, x + 3, y, 1, 2, '#57b96a');
    if (flowers) {
      P(g, x + 1, y - 2, 1, 1, flowers[0]);
      P(g, x + 4, y - 1, 1, 1, flowers[1] || flowers[0]);
    }
  }
  function pottedPlant(g, x, y, lit, variant) {
    /* pot top-left x,y; ~9 wide x 11 tall */
    P(g, x + 1, y + 6, 7, 6, '#2a1a1c');
    P(g, x + 1, y + 6, 7, 1, '#c96a3e');
    P(g, x + 2, y + 7, 5, 4, variant === 1 ? '#b96a45' : '#c97a4a');
    P(g, x + 2, y + 7, 1, 4, '#e8a06a');
    P(g, x + 7, y + 7, 1, 4, '#7a4530');
    P(g, x, y + 5, 9, 2, '#8a4a34');
    P(g, x, y + 5, 9, 1, '#d98a58');
    P(g, x + 3, y + 1, 3, 5, '#2f7a48');
    var leaves = variant === 1
      ? [[1, 2, '#57b96a'], [6, 1, '#3f9c56'], [2, 0, '#78cf6e'], [7, 3, '#3f9c56'], [4, 0, '#c08aff']]
      : [[1, 3, '#3f9c56'], [6, 2, '#57b96a'], [2, 1, '#57b96a'], [7, 0, '#3f9c56'], [4, 0, '#ffe06a'], [5, 2, '#fff3d4']];
    for (var i = 0; i < leaves.length; i++) {
      P(g, x + leaves[i][0], y + leaves[i][1], 2, 2, leaves[i][2]);
      if (i < 3) P(g, x + leaves[i][0], y + leaves[i][1], 1, 1, '#a8ea9a');
    }
    if (lit) P(g, x + 4, y + 1, 1, 1, '#fff3b5');
  }
  function barrel(g, x, yBottom, w, h, lit) {
    var x0 = x, y0 = yBottom - h + 1;
    var cols = ['#4a2b1c', '#7a4a2c', '#a0683d', '#c98b55', '#3a2118'];
    P(g, x0, y0, w, h, '#2a1714');
    for (var i = 0; i < w - 2; i += 2) {
      P(g, x0 + 1 + i, y0 + 1, 2, h - 2, cols[(i / 2) % 3 + 1]);
      P(g, x0 + 1 + i, y0 + 1, 1, h - 2, cols[(i / 2) % 2 ? 3 : 2]);
    }
    P(g, x0 + 1, y0 + 1, 1, h - 2, '#c98b55');
    P(g, x0 + w - 2, y0 + 1, 1, h - 2, '#5a3520');
    /* hoops */
    for (var hi = 0; hi < 2; hi++) {
      var hy = y0 + 3 + hi * Math.max(4, Math.round(h * 0.45));
      P(g, x0, hy, w, 2, IRON.dark);
      P(g, x0 + 1, hy, w - 2, 1, IRON.light);
      P(g, x0 + 2, hy, 1, 1, IRON.hi);
    }
    /* top */
    P(g, x0 + 1, y0, w - 2, 2, '#8a5a36');
    P(g, x0 + 2, y0, w - 4, 1, '#d5a66c');
    P(g, x0 + Math.floor(w / 2), y0 + 3, 2, 2, '#2a1714');
    if (lit) P(g, x0 + 2, y0 + 2, 1, 2, '#ffe3a0');
  }
  function crate(g, x, y, w, h, seed) {
    P(g, x, y, w, h, '#2a1714');
    P(g, x + 1, y + 1, w - 2, h - 2, '#b88452');
    P(g, x + 1, y + 1, w - 2, 1, '#e8b77c');
    P(g, x + 1, y + 1, 1, h - 2, '#d5a66c');
    P(g, x + w - 2, y + 1, 1, h - 2, '#7a4e30');
    P(g, x + 1, y + Math.floor(h / 2), w - 2, 1, '#6a4029');
    P(g, x + Math.floor(w / 2), y + 1, 1, h - 2, '#6a4029');
    linePx(g, x + 2, y + 2, x + w - 3, y + h - 3, '#6a4029');
    linePx(g, x + w - 3, y + 2, x + 2, y + h - 3, '#6a4029');
    P(g, x + 1, y + 1, 1, 1, '#ffe06a');
    P(g, x + w - 2, y + 1, 1, 1, '#ffe06a');
    P(g, x + 1, y + h - 2, 1, 1, '#ffe06a');
    P(g, x + w - 2, y + h - 2, 1, 1, '#ffe06a');
  }
  function ropeCoil(g, cx, y, lit) {
    P(g, cx - 6, y, 12, 4, '#2a1c18');
    P(g, cx - 5, y, 10, 2, '#c9a46a');
    P(g, cx - 4, y + 1, 8, 1, '#e9d3a0');
    P(g, cx - 6, y + 2, 12, 1, '#8a6844');
    P(g, cx - 3, y - 2, 6, 2, '#b08a55');
    P(g, cx - 2, y - 2, 4, 1, '#e9d3a0');
    P(g, cx - 5, y + 2, 10, 2, '#a66a42');
    P(g, cx - 2, y + 3, 4, 2, '#c98b55');
    if (lit) P(g, cx - 1, y - 1, 1, 1, '#fff3b5');
  }

  /* ------------------------------------------------------------------ */
  /*  style painters                                                     */
  /* ------------------------------------------------------------------ */
  function paintCottage(g, spec, lit) {
    var cx = spec.cx, FL = spec.FL, FR = spec.FR, W = FR - FL;
    var FB = spec.FB, B = FB - 4, wallBottom = FB - 2;
    var tp = timberPalette(spec), sp = stonePalette(spec);
    var roof = spec.roofPal;
    var frame = spec.walls === 'stone' ? { out: sp.outline, beam: sp.dark, beamL: sp.light, beamD: sp.shade } : { out: tp.out, beam: tp.beam, beamL: tp.beamL, beamD: tp.beamD };
    var chimX = cx + Math.round(W * 0.24);
    drawChimney(g, chimX, 8, 41, 11, { outline: '#2a1718', base: '#8a4b36', light: '#bd6f4e', hi: '#e09a6e', dark: '#5c2d27', mortar: '#3a1c20', style: 'brick' });
    paintWall(g, FL + 4, 54, W - 8, wallBottom - 54, spec, { seed: 11 });
    foundation(g, FL + 2, wallBottom - 6, W - 4, 6, sp, 12);
    /* windows */
    var wx1 = cx - 32, wx2 = cx + 20, wy = 64;
    drawWindow(g, wx1, wy, 12, 13, lit, 'warm', frame, { curtains: true, sill: false, curtain: '#f1dfb2', curtainD: '#c9ab7c', curtainL: '#fff4d2' });
    drawWindow(g, wx2, wy, 12, 13, lit, 'warm', frame, { curtains: true, sill: false, curtain: '#f1dfb2', curtainD: '#c9ab7c', curtainL: '#fff4d2' });
    flowerBox(g, wx1 - 2, wy + 16, 16, lit);
    flowerBox(g, wx2 - 2, wy + 16, 16, lit);
    /* door */
    var coal = { out: '#2a1718', base: '#7a4a2c', light: '#c98b55', hi: '#e8c48a', dark: '#4a2a1c', beam: tp.beam, beamL: tp.beamL, beamD: tp.beamD };
    drawDoor(g, cx, B, 9, 22, coal, {
      frame: frame, panels: true, hinges: true, handle: 'ring',
      window: { w: 7, h: 5, y: 4, lit: lit, kind: 'warm' },
      stepPal: sp, stepHalf: 13
    });
    /* roof */
    shingleRoof(g, cx, 14, 55, 11, W / 2 + 2, roof, { rowH: 4, seed: 2, fasciaColor: tp.beam, fasciaLight: tp.beamL, fasciaDark: tp.beamD });
    roundWindow(g, cx, 34, 6, lit, 'warm', frame);
    /* tiny eave plants & ivy */
    var ivy = [[FR - 7, 82], [FR - 6, 78], [FR - 8, 74], [FR - 6, 70], [FR - 7, 66], [FR - 9, 62], [FR - 8, 58]];
    for (var i = 0; i < ivy.length; i++) {
      P(g, ivy[i][0], ivy[i][1], 3, 3, i % 2 ? '#2f7a52' : '#1f5c45');
      P(g, ivy[i][0], ivy[i][1], 2, 1, '#57ad6c');
      if (i % 3 === 0) P(g, ivy[i][0] + 1, ivy[i][1] + 1, 1, 1, '#ffe06a');
    }
    grassTuft(g, FL - 1, wallBottom - 3, ['#ffe06a', '#ff7a9c']);
    grassTuft(g, FR - 6, wallBottom - 3, ['#ff7a9c', '#fff8e8']);
    /* door lanterns */
    drawLantern(g, cx - 18, 67, 5, 9, lit);
    drawLantern(g, cx + 13, 67, 5, 9, lit);
    if (spec.signShow) hangingSign(g, spec, 'left', 34, spec.signIcon, spec.signTheme, lit, FL + 11);
  }

  function paintInn(g, spec, lit) {
    var cx = spec.cx, FL = spec.FL, FR = spec.FR, W = FR - FL;
    var FB = spec.FB, B = FB - 4, wallBottom = FB - 2;
    var tp = timberPalette(spec), sp = stonePalette(spec);
    var roof = spec.roofPal;
    var frame = spec.walls === 'stone' ? { out: sp.outline, beam: sp.dark, beamL: sp.light, beamD: sp.shade } : { out: tp.out, beam: tp.beam, beamL: tp.beamL, beamD: tp.beamD };
    var chimX = cx + Math.round(W * 0.3);
    drawChimney(g, chimX, 6, 40, 12, { outline: '#25161a', base: '#8a4b36', light: '#bd6f4e', hi: '#e09a6e', dark: '#5c2d27', mortar: '#3a1c20', style: 'brick' }, { band: 13 });
    /* walls */
    paintWall(g, FL + 2, 42, W - 4, wallBottom - 42, spec, { seed: 21, midBeam: false });
    foundation(g, FL + 1, wallBottom - 7, W - 2, 7, sp, 22);
    /* heavy horizontal beam between floors */
    P(g, FL + 2, 66, W - 4, 4, tp.beam);
    P(g, FL + 2, 66, W - 4, 1, tp.beamL);
    P(g, FL + 2, 69, W - 4, 1, tp.beamD);
    for (var bx = FL + 8; bx < FR - 6; bx += 12) P(g, bx, 67, 2, 2, tp.beamD);
    /* upper windows */
    var uy = 54, uh = 10;
    drawWindow(g, cx - 31, uy, 13, uh, lit, 'warm', frame, { curtains: true, sill: true, curtain: '#f1dfb2', curtainD: '#c9ab7c' });
    drawWindow(g, cx + 18, uy, 13, uh, lit, 'warm', frame, { curtains: true, sill: true, curtain: '#f1dfb2', curtainD: '#c9ab7c' });
    roundWindow(g, cx, 59, 5, lit, 'warm', frame);
    /* lower windows */
    var ly = 72, lh = 13;
    drawWindow(g, cx - 34, ly, 13, lh, lit, 'warm', frame, { curtains: true, sill: false, curtain: '#f1dfb2', curtainD: '#c9ab7c' });
    drawWindow(g, cx + 21, ly, 13, lh, lit, 'warm', frame, { curtains: true, sill: false, curtain: '#f1dfb2', curtainD: '#c9ab7c' });
    flowerBox(g, cx - 35, ly + 16, 16, lit);
    flowerBox(g, cx + 20, ly + 16, 16, lit);
    /* door */
    var dcol = { out: '#24161c', base: '#6e3f28', light: '#c98b55', hi: '#e8c48a', dark: '#3f2318', beam: tp.beam, beamL: tp.beamL, beamD: tp.beamD };
    drawDoor(g, cx, B, 10, 21, dcol, {
      frame: frame, panels: true, bands: [15], hinges: true, handle: 'ring',
      window: { w: 9, h: 6, y: 4, lit: lit, kind: 'warm' },
      stepPal: sp, stepHalf: 14
    });
    /* red carpet strip on step */
    P(g, cx - 7, B + 1, 14, 2, '#a9362e');
    P(g, cx - 6, B + 1, 12, 1, '#e06a4a');
    /* roof */
    shingleRoof(g, cx, 10, 49, 15, W / 2 + 5, roof, { rowH: 4, seed: 3, fasciaColor: tp.beam, fasciaLight: tp.beamL, fasciaDark: tp.beamD });
    /* central dormer */
    var dw = 16;
    shingleRoof(g, cx, 23, 34, 3, dw + 1, roof, { rowH: 3, seed: 9, fascia: false, corbels: false });
    var dpal = spec.walls === 'stone' ? sp : tp;
    if (spec.walls === 'stone') stoneWall(g, cx - dw / 2, 34, dw, 14, dpal, 23);
    else timberWall(g, cx - dw / 2, 34, dw, 14, tp, 23, { midBeam: false });
    P(g, cx - dw / 2, 34, dw, 2, tp.beamD);
    P(g, cx - dw / 2, 47, dw, 2, tp.beamD);
    drawWindow(g, cx - 5, 37, 10, 8, lit, 'warm', frame, { sill: true, curtains: true, curtain: '#f1dfb2', curtainD: '#c9ab7c' });
    P(g, cx - dw / 2 - 1, 34, 1, 15, tp.beamD);
    P(g, cx + dw / 2, 34, 1, 15, tp.beamD);
    /* wall lanterns */
    drawLantern(g, cx - 19, 66, 5, 9, lit);
    drawLantern(g, cx + 14, 66, 5, 9, lit);
    /* little topiary pots at the corners */
    pottedPlant(g, FL + 1, wallBottom - 11, lit, 0);
    pottedPlant(g, FR - 9, wallBottom - 11, lit, 1);
    if (spec.signShow) hangingSign(g, spec, 'right', 34, spec.signIcon, spec.signTheme, lit, FR - 12);
  }

  function paintApothecary(g, spec, lit) {
    var cx = spec.cx, FL = spec.FL, FR = spec.FR, W = FR - FL;
    var FB = spec.FB, B = FB - 4, wallBottom = FB - 2;
    var tp = timberPalette(spec), sp = stonePalette(spec);
    var roof = spec.roofPal;
    var frame = spec.walls === 'stone' ? { out: sp.outline, beam: sp.dark, beamL: sp.light, beamD: sp.shade } : { out: tp.out, beam: tp.beam, beamL: tp.beamL, beamD: tp.beamD };
    /* copper stove pipe chimney */
    var pipeX = cx + 22;
    drawChimney(g, pipeX, 14, 40, 8, { outline: '#1c2228', base: '#4f7a6a', light: '#8fbfa6', hi: '#d5f0dc', dark: '#2c4a42', mortar: '#233b36', style: 'stone' }, { band: 21 });
    P(g, pipeX - 2, 12, 12, 3, '#1c2228');
    P(g, pipeX - 1, 12, 10, 2, '#7fae9a');
    P(g, pipeX, 12, 4, 1, '#d5f0dc');
    /* walls */
    paintWall(g, FL + 6, 52, W - 12, wallBottom - 52, spec, { seed: 31 });
    foundation(g, FL + 4, wallBottom - 6, W - 8, 6, sp, 32);
    /* left shop window with display bottles */
    var lx = cx - 33, ly = 67;
    drawWindow(g, lx, ly, 17, 15, lit, 'green', frame, { curtains: false, sill: true });
    /* display shelves and jars inside glass */
    P(g, lx + 1, ly + 5, 15, 1, '#3f5a49');
    P(g, lx + 1, ly + 10, 15, 1, '#3f5a49');
    var bottleCols = ['#7fe0a0', '#ffd35e', '#c08aff', '#ff8f6e', '#8fd8ff'];
    for (var i = 0; i < 7; i++) {
      var bxp = lx + 2 + (i % 4) * 4 + (i > 3 ? 2 : 0);
      var byp = ly + (i > 3 ? 6 : 1);
      var bc = bottleCols[i % bottleCols.length];
      P(g, bxp, byp + 1, 2, 3, bc);
      P(g, bxp, byp, 1, 1, '#f4fff8');
      P(g, bxp, byp + 1, 1, 1, '#ffffff');
    }
    /* right window */
    var rx = cx + 16, ryw = 12;
    drawWindow(g, rx, 68, ryw, 13, lit, 'green', frame, { curtains: true, curtain: '#e1e7cc', curtainD: '#9fb08a', curtainL: '#f6fbe6', sill: false });
    flowerBox(g, rx - 2, 85, 16, lit, ['#c08aff', '#ffe06a', '#9be38a', '#ffd0dc']);
    /* door */
    var dcol = { out: '#18241e', base: '#3f6e56', light: '#8fbfa0', hi: '#d8f0dc', dark: '#284a3a', beam: tp.beam, beamL: tp.beamL, beamD: tp.beamD };
    drawDoor(g, cx, B, 8, 21, dcol, {
      frame: frame, arch: true, hinges: true, handle: 'ring',
      roundWindow: { r: 3, y: 5, lit: lit, kind: 'green' },
      stepPal: sp, stepHalf: 12
    });
    /* roof */
    shingleRoof(g, cx, 12, 54, 7, W / 2 + 2, roof, { rowH: 4, seed: 4, fasciaColor: tp.beam, fasciaLight: tp.beamL, fasciaDark: tp.beamD });
    roundWindow(g, cx, 35, 6, lit, 'green', frame);
    /* brass ridge finial */
    P(g, cx - 1, 4, 2, 7, '#8a6a2a');
    P(g, cx - 1, 4, 1, 6, '#ffd05a');
    discPx(g, cx, 5, 2, '#b98f45');
    P(g, cx - 1, 4, 1, 1, '#fff4bf');
    /* striped shop awning over left window */
    stripedAwning(g, spec, FL + 4, lx + 21, 58, 63, 65);
    /* hanging herb bundles under the right eave */
    function herbs(x, y, col) {
      P(g, x + 2, y, 2, 2, '#8a5a3c');
      P(g, x + 1, y + 2, 4, 3, col);
      P(g, x + 2, y + 2, 2, 4, '#57b96a');
      P(g, x + 1, y + 5, 1, 2, col);
      P(g, x + 4, y + 5, 1, 2, '#3f9c56');
      P(g, x + 2, y + 1, 1, 1, '#e8dcc0');
    }
    herbs(cx + 12, 58, '#c08aff');
    herbs(cx + 30, 58, '#9be38a');
    /* potted plants at the base */
    pottedPlant(g, FL + 1, wallBottom - 10, lit, 1);
    pottedPlant(g, FR - 10, wallBottom - 10, lit, 0);
    /* door lantern hanging over the doorway */
    drawLantern(g, cx - 2, 60, 5, 8, lit);
    if (spec.signShow) hangingSign(g, spec, 'left', 46, spec.signIcon, spec.signTheme, lit, FL + 8);
  }

  function stripedAwning(g, spec, x1, x2, yTop, yBot, valBottom) {
    var roof = spec.roofPal;
    var cream = '#f4e6c4';
    var creamD = '#d6c294';
    var width = x2 - x1;
    var height = yBot - yTop;
    for (var y = yTop; y <= yBot; y++) {
      var t = (y - yTop) / Math.max(1, height);
      var inset = Math.round((1 - t) * 3);
      var xa = x1 + inset, xb = x2 - inset;
      P(g, xa, y, xb - xa + 1, 1, y === yTop ? roof.hi : (y === yBot ? roof.outline : roof.base));
      for (var sx = 0; sx < width; sx += 4) {
        var band = Math.floor((sx + x1) / 4) % 2;
        var bx = x1 + sx + inset;
        var bw = Math.min(4, x2 - inset - bx);
        if (bw <= 0) continue;
        var c = band ? cream : roof.main;
        if (y === yTop) c = band ? '#fffbe8' : roof.hi;
        else if (y === yBot) c = band ? creamD : roof.dark;
        else if (y === yBot - 1) c = band ? '#e8d6ae' : roof.shade;
        P(g, bx, y, bw, 1, c);
      }
      P(g, xa, y, 1, 1, roof.outline);
      P(g, xb, y, 1, 1, roof.outline);
    }
    /* scalloped valance */
    for (var vx = x1; vx <= x2; vx += 6) {
      var vband = Math.floor((vx - x1) / 6) % 2;
      var vcol = vband ? cream : roof.main;
      var vcolD = vband ? creamD : roof.shade;
      var w = Math.min(6, x2 - vx + 1);
      P(g, vx, yBot + 1, w, 2, vcolD);
      P(g, vx, yBot + 1, w, 1, vcol);
      if (w >= 5) { P(g, vx + 1, yBot + 3, w - 2, 1, vcolD); P(g, vx + 2, valBottom, Math.max(1, w - 4), 1, roof.outline); }
      P(g, vx, yBot, 1, 2, roof.outline);
    }
    P(g, x1, yBot + 1, x2 - x1 + 1, 1, roof.outline);
  }

  function paintSmith(g, spec, lit) {
    var cx = spec.cx, FL = spec.FL, FR = spec.FR, W = FR - FL;
    var FB = spec.FB, B = FB - 4, wallBottom = FB - 2;
    var tp = timberPalette(spec), sp = stonePalette(spec);
    var roof = spec.roofPal;
    var frame = spec.walls === 'stone' ? { out: sp.outline, beam: sp.dark, beamL: sp.light, beamD: sp.shade } : { out: tp.out, beam: tp.beam, beamL: tp.beamL, beamD: tp.beamD };
    /* great forge chimney */
    var chimX = cx - 38;
    drawChimney(g, chimX, 6, 42, 18, { outline: '#1b1820', base: '#807a70', light: '#b4ad9d', hi: '#e2d9c4', dark: '#55504f', mortar: '#37343a', style: 'stone' }, { band: 14 });
    P(g, chimX + 2, 9, 14, 2, '#2b2a2f');
    P(g, chimX + 4, 10, 8, 2, 'rgba(255,150,70,0.35)');
    /* walls */
    paintWall(g, FL + 3, 48, W - 6, wallBottom - 48, spec, { seed: 41 });
    foundation(g, FL + 2, wallBottom - 7, W - 4, 7, sp, 42);
    /* forge window / arched opening */
    var fcx = cx - 22;
    archWindow(g, fcx, 64, 84, 8, lit, 'forge', frame, { cap: false });
    /* grate bars and interior fire */
    P(g, fcx - 8, 75, 17, 1, '#161a26');
    P(g, fcx - 8, 80, 17, 1, '#161a26');
    P(g, fcx - 2, 64, 1, 21, '#161a26');
    P(g, fcx + 2, 68, 1, 17, '#161a26');
    P(g, fcx - 7, 84, 15, 2, sp.outline);
    P(g, fcx - 6, 84, 13, 1, sp.light);
    /* right window with iron bars */
    var rx = cx + 18;
    drawWindow(g, rx, 68, 13, 13, lit, 'warm', frame, { curtains: false, sill: false, bars: true });
    P(g, rx - 4, 84, 21, 2, sp.outline);
    P(g, rx - 3, 84, 19, 1, sp.light);
    /* door */
    var dcol = { out: '#19161c', base: '#4a3024', light: '#8a5c3c', hi: '#c98b55', dark: '#2c1b16', beam: sp.dark, beamL: sp.light, beamD: sp.outline };
    drawDoor(g, cx, B, 9, 21, dcol, {
      frame: frame, panels: false, bands: [5, 13], hinges: true, handle: 'ring', brace: false,
      window: { w: 7, h: 4, y: 2, lit: lit, kind: 'forge' },
      stepPal: sp, stepHalf: 14
    });
    /* lintel over door */
    P(g, cx - 12, B - 24, 25, 3, sp.dark);
    P(g, cx - 12, B - 24, 25, 1, sp.light);
    /* roof */
    shingleRoof(g, cx, 20, 53, 20, W / 2 + 4, roof, { rowH: 4, seed: 5, fascia: false });
    /* heavy iron eave and ridge straps */
    P(g, cx - (W / 2 + 5), 53, W + 11, 5, IRON.outline);
    P(g, cx - (W / 2 + 4), 53, W + 9, 2, IRON.base);
    P(g, cx - (W / 2 + 4), 53, W + 9, 1, IRON.light);
    P(g, cx - (W / 2 + 4), 55, W + 9, 1, IRON.dark);
    for (var rx2 = cx - (W / 2 + 2); rx2 < cx + W / 2; rx2 += 8) {
      P(g, rx2, 54, 2, 1, IRON.hi);
      P(g, cx - (W / 2 + 4), 57, 3, 2, sp.outline);
    }
    P(g, cx - 20, 17, 41, 3, IRON.outline);
    P(g, cx - 19, 17, 39, 2, IRON.base);
    P(g, cx - 19, 17, 39, 1, IRON.light);
    for (var rv = cx - 16; rv < cx + 18; rv += 7) P(g, rv, 18, 2, 1, IRON.hi);
    /* firewood stack at right base */
    function log(x, y, w) {
      P(g, x, y, w, 6, '#24161a');
      P(g, x + 1, y + 1, w - 2, 4, '#8a5a36');
      P(g, x + 1, y + 1, w - 2, 1, '#c98b55');
      P(g, x + 2, y + 2, 3, 2, '#d9a46a');
      P(g, x + 2, y + 2, 1, 1, '#f0c48a');
    }
    log(FR - 7, wallBottom - 11, 12);
    log(FR - 5, wallBottom - 6, 13);
    log(FR - 1, wallBottom - 11, 7);
    /* door lantern */
    drawLantern(g, cx - 2, 59, 5, 9, lit);
    if (spec.signShow) hangingSign(g, spec, 'right', 34, spec.signIcon, spec.signTheme, lit, FR - 12);
  }

  function paintTemple(g, spec, lit) {
    var cx = spec.cx, FL = spec.FL, FR = spec.FR, W = FR - FL;
    var FB = spec.FB, wallBottom = FB - 2, doorBottom = FB - 8;
    var tp = timberPalette(spec), sp = stonePalette(spec);
    var roof = spec.roofPal;
    var stoneMode = spec.walls === 'stone';
    var frame = stoneMode ? { out: sp.outline, beam: sp.dark, beamL: sp.light, beamD: sp.shade } : { out: tp.out, beam: tp.beam, beamL: tp.beamL, beamD: tp.beamD };
    var wallPal = stoneMode ? {
      base: sp.base, light: sp.light, hi: sp.hi, dark: sp.dark, shade: sp.shade, mortar: sp.mortar, outline: sp.outline, crack: sp.crack
    } : {
      base: tp.plaster, light: tp.light, hi: '#fff8e0', dark: tp.dark, shade: tp.beam, mortar: tp.beam, outline: tp.out, crack: tp.beamD
    };
    var lightPal = {
      base: mixHex(wallPal.base, '#fffbe8', 0.28), light: mixHex(wallPal.light, '#ffffff', 0.2),
      hi: '#fffdf0', dark: mixHex(wallPal.dark, '#ffffff', 0.15), shade: mixHex(wallPal.shade, '#ffffff', 0.1),
      mortar: mixHex(wallPal.mortar, '#ffffff', 0.85), outline: wallPal.outline, crack: wallPal.crack
    };
    /* main wall body */
    if (stoneMode) marbleWall(g, FL + 1, 52, W - 2, wallBottom - 52, sp, 51);
    else timberWall(g, FL + 1, 52, W - 2, wallBottom - 52, tp, 51, { midBeam: false });
    /* main roof behind the pediment */
    shingleRoof(g, cx, 26, 55, 24, W / 2 + 6, roof, { rowH: 4, seed: 6, fasciaColor: '#7a5a2a', fasciaLight: '#ffd87a', fasciaDark: '#4a341c', corbels: false });
    /* stone/stucco gold eave band */
    P(g, cx - (W / 2 + 7), 55, W + 15, 3, '#7a5a2a');
    P(g, cx - (W / 2 + 6), 55, W + 13, 1, '#ffe08a');
    P(g, cx - (W / 2 + 7), 57, W + 15, 1, '#3f2c1c');
    /* central projecting bay */
    if (stoneMode) marbleWall(g, cx - 20, 46, 40, wallBottom - 46, lightPal, 52);
    else timberWall(g, cx - 20, 46, 40, wallBottom - 46, tp, 52, { midBeam: false });
    P(g, cx - 20, 46, 1, wallBottom - 46, wallPal.outline);
    P(g, cx + 19, 46, 1, wallBottom - 46, wallPal.outline);
    /* --- pediment --- */
    var apY = 16, baseY = 47, halfBase = 24;
    for (var y = apY; y <= baseY; y++) {
      var half = Math.round((y - apY) / (baseY - apY) * halfBase);
      P(g, cx - half, y, half * 2 + 1, 1, lightPal.base);
      if (half > 1) {
        P(g, cx - half, y, 1, 1, lightPal.light);
        P(g, cx + half, y, 1, 1, lightPal.dark);
        P(g, cx - half + 2, y, Math.max(1, half - 2), 1, lightPal.light);
        P(g, cx + 1, y, Math.max(1, half - 2), 1, mixHex(lightPal.base, lightPal.shade, 0.3));
      }
      /* gold/roof-coloured raking cornice */
      var edgeCol = y % 4 === 0 ? roof.hi : (y % 4 === 1 ? roof.main : (y % 4 === 2 ? roof.shade : roof.dark));
      P(g, cx - half - 2, y, 3, 1, roof.outline);
      P(g, cx - half, y, 2, 1, edgeCol);
      P(g, cx + half - 1, y, 2, 1, edgeCol);
      P(g, cx + half + 1, y, 3, 1, roof.outline);
    }
    /* inner pediment line and ornament */
    for (var py = apY + 5; py < baseY - 4; py++) {
      var ih = Math.round((py - apY - 5) / (baseY - apY - 9) * (halfBase - 6));
      if ((py % 2) === 0) {
        P(g, cx - ih, py, 1, 1, lightPal.mortar);
        P(g, cx + ih, py, 1, 1, lightPal.mortar);
      }
    }
    /* base cornice of pediment */
    P(g, cx - 26, 46, 53, 3, wallPal.outline);
    P(g, cx - 25, 46, 51, 2, lightPal.light);
    P(g, cx - 24, 46, 49, 1, lightPal.hi);
    P(g, cx - 25, 48, 51, 2, wallPal.dark);
    P(g, cx - 24, 49, 49, 1, '#d9b25c');
    /* rose window in the pediment */
    var roseFrame = { out: '#4a341c', beam: '#b98f45', beamL: '#ffe08a', beamD: '#7a5a2a' };
    roundWindow(g, cx, 33, 6, lit, 'warm', roseFrame);
    /* akroteria */
    P(g, cx - 2, 10, 4, 7, '#7a5a2a');
    P(g, cx - 1, 10, 2, 6, '#ffd05a');
    P(g, cx - 2, 8, 4, 3, '#ffe884');
    P(g, cx - 1, 8, 2, 2, '#fffbe8');
    P(g, cx - 27, 43, 3, 5, '#7a5a2a');
    P(g, cx + 24, 43, 3, 5, '#7a5a2a');
    P(g, cx - 26, 43, 1, 4, '#ffd05a');
    P(g, cx + 25, 43, 1, 4, '#ffd05a');
    /* sun plaque above door */
    discPx(g, cx, 58, 6, '#7a5a2a');
    discPx(g, cx, 58, 5, '#d9b25c');
    discPx(g, cx, 58, 3, '#ffe06a');
    P(g, cx - 3, 58, 7, 1, '#ffd05a');
    P(g, cx, 54, 1, 9, '#fff0a0');
    P(g, cx - 1, 56, 2, 2, '#fffbe8');
    /* side stained glass windows */
    var leftWin = cx - 27, rightWin = cx + 27;
    archWindow(g, leftWin, 61, 83, 5, lit, 'saint', frame, { cap: false });
    archWindow(g, rightWin, 61, 83, 5, lit, 'saint', frame, { cap: false });
    /* outer columns */
    function column(x, top, bottom, wide) {
      var half = wide ? 4 : 3;
      /* capital */
      P(g, x - half - 1, top - 4, half * 2 + 3, 4, wallPal.outline);
      P(g, x - half, top - 4, half * 2 + 1, 2, lightPal.light);
      P(g, x - half - 1, top - 1, half * 2 + 3, 1, lightPal.dark);
      P(g, x - half - 2, top - 5, 2, 2, '#d9b25c');
      P(g, x + half, top - 5, 2, 2, '#d9b25c');
      /* shaft */
      P(g, x - half, top, half * 2 + 1, bottom - top, wallPal.outline);
      P(g, x - half + 1, top, half * 2 - 1, bottom - top, lightPal.base);
      P(g, x - half + 1, top, 2, bottom - top, lightPal.light);
      P(g, x + half - 2, top, 2, bottom - top, lightPal.dark);
      for (var fy = top + 4; fy < bottom - 2; fy += 6) P(g, x - half + 2, fy, half * 2 - 4, 1, lightPal.mortar);
      /* base */
      P(g, x - half - 1, bottom - 4, half * 2 + 3, 4, wallPal.outline);
      P(g, x - half, bottom - 4, half * 2 + 1, 2, lightPal.light);
      P(g, x - half - 2, bottom - 1, half * 2 + 5, 2, lightPal.dark);
      P(g, x - half - 2, bottom + 1, half * 2 + 5, 1, wallPal.outline);
    }
    column(FL + 4, 59, 92, true);
    column(FR - 4, 59, 92, true);
    /* inner pilasters */
    function pilaster(x, top, bottom, w) {
      P(g, x, top, w, bottom - top, wallPal.outline);
      P(g, x + 1, top, w - 2, bottom - top, lightPal.base);
      P(g, x + 1, top, 2, bottom - top, lightPal.light);
      P(g, x + w - 3, top, 2, bottom - top, lightPal.dark);
      P(g, x - 1, top - 4, w + 2, 4, wallPal.outline);
      P(g, x, top - 4, w, 2, lightPal.hi);
      P(g, x - 1, top - 1, w + 2, 1, '#d9b25c');
      P(g, x - 1, bottom - 4, w + 2, 4, wallPal.outline);
      P(g, x, bottom - 4, w, 2, lightPal.light);
      for (var fy = top + 4; fy < bottom - 5; fy += 7) P(g, x + w / 2 - 1, fy, 1, 3, lightPal.mortar);
    }
    pilaster(cx - 20, 53, 92, 6);
    pilaster(cx + 14, 53, 92, 6);
    /* temple double doors */
    var dcol = { out: '#3f2c1c', base: '#d7b878', light: '#fff0c4', hi: '#fffbe8', dark: '#a07a42', beam: '#8a6a34', beamL: '#e0b45e', beamD: '#5c4220' };
    var doorFrame = { out: '#4a341c', beam: '#b98f45', beamL: '#ffe08a', beamD: '#7a5a2a' };
    drawDoor(g, cx, doorBottom, 8, 23, dcol, {
      frame: doorFrame, arch: true, double: true, handle: 'double', hinges: false, panels: false,
      bands: [3, 16], cols: ['#d9b878', '#c9a45e', '#e5c88e', '#b8904e', '#d7b878'], step: false
    });
    /* door gold inlay */
    P(g, cx - 5, doorBottom - 8, 3, 3, '#ffe06a');
    P(g, cx + 3, doorBottom - 8, 3, 3, '#ffe06a');
    P(g, cx - 4, doorBottom - 7, 1, 1, '#fffbe8');
    P(g, cx + 4, doorBottom - 7, 1, 1, '#fffbe8');
    /* grand steps */
    function stepRow(x0, x1, y, h) {
      P(g, x0, y, x1 - x0 + 1, h, wallPal.outline);
      P(g, x0 + 1, y, x1 - x0 - 1, h - 2, lightPal.base);
      P(g, x0 + 1, y, x1 - x0 - 1, 1, lightPal.hi);
      P(g, x0 + 1, y + 1, x1 - x0 - 1, 1, lightPal.light);
      P(g, x0 + 1, y + h - 2, x1 - x0 - 1, 1, wallPal.dark);
      for (var sx = x0 + 6; sx < x1 - 3; sx += 9) P(g, sx, y + 1, 1, h - 2, wallPal.mortar);
    }
    stepRow(cx - 22, cx + 22, 89, 2);
    stepRow(cx - 25, cx + 25, 91, 2);
    stepRow(cx - 28, cx + 28, 93, 3);
    /* braziers on the steps */
    function brazier(x, yTop, yBase) {
      P(g, x - 3, yBase - 9, 7, 9, wallPal.outline);
      P(g, x - 2, yBase - 8, 5, 7, lightPal.base);
      P(g, x - 2, yBase - 8, 2, 7, lightPal.light);
      P(g, x + 1, yBase - 8, 2, 7, lightPal.dark);
      P(g, x - 4, yBase - 11, 9, 2, '#7a5a2a');
      P(g, x - 3, yBase - 11, 7, 1, '#ffe08a');
      P(g, x - 4, yBase - 4, 9, 2, '#d9b25c');
      P(g, x - 3, yBase - 4, 7, 1, '#fff0a4');
      P(g, x - 3, yTop, 7, 4, '#4a341c');
      P(g, x - 2, yTop, 5, 2, '#7a5a2a');
      P(g, x - 1, yTop + 1, 3, 2, '#ff9a3c');
    }
    brazier(cx - 17, 74, 90);
    brazier(cx + 18, 74, 90);
    if (spec.signShow) hangingSign(g, spec, 'left', 34, spec.signIcon, spec.signTheme, lit, FL + 15);
  }

  function whetherMute(hex, amount) {
    return mixHex(hex, '#ffffff', amount);
  }
  /* (kept as a named helper for older content patches) */

  function paintTavern(g, spec, lit) {
    var cx = spec.cx, FL = spec.FL, FR = spec.FR, W = FR - FL;
    var FB = spec.FB, B = FB - 4, wallBottom = FB - 2;
    var tp = timberPalette(spec), sp = stonePalette(spec);
    var roof = spec.roofPal;
    var frame = spec.walls === 'stone' ? { out: sp.outline, beam: sp.dark, beamL: sp.light, beamD: sp.shade } : { out: tp.out, beam: tp.beam, beamL: tp.beamL, beamD: tp.beamD };
    var chimX = cx - 28;
    drawChimney(g, chimX, 8, 36, 11, { outline: '#2a1718', base: '#8a4b36', light: '#bd6f4e', hi: '#e09a6e', dark: '#5c2d27', mortar: '#3a1c20', style: 'brick' }, { band: 14 });
    /* wall base */
    var wallX = FL + 4, wallW = W - 8, gableApexY = 20, gableBaseY = 56;
    paintWall(g, wallX, gableBaseY, wallW, wallBottom - gableBaseY, spec, { seed: 61, midBeam: false });
    /* gable triangle */
    var wallPal = spec.walls === 'stone' ? sp : tp;
    for (var y = gableApexY; y < gableBaseY; y++) {
      var t = (y - gableApexY) / (gableBaseY - gableApexY);
      var half = Math.round(t * (wallW / 2));
      var xl = cx - half, xr = cx + half;
      if (spec.walls === 'stone') {
        P(g, xl, y, xr - xl + 1, 1, (y % 6 === 0) ? sp.mortar : sp.base);
        if (y % 6 === 1) P(g, xl, y, xr - xl + 1, 1, sp.light);
        P(g, xl, y, 2, 1, sp.light);
        P(g, xr - 1, y, 2, 1, sp.dark);
      } else {
        P(g, xl, y, xr - xl + 1, 1, (y % 9 === 0) ? tp.dark : tp.plaster);
        P(g, xl, y, Math.min(3, xr - xl + 1), 1, tp.light);
        P(g, Math.max(xl, xr - 2), y, 2, 1, tp.dark);
      }
    }
    /* gable half-timbering */
    var beam = spec.walls === 'stone' ? sp.shade : tp.beam;
    var beamL = spec.walls === 'stone' ? sp.light : tp.beamL;
    var beamD = spec.walls === 'stone' ? sp.outline : tp.beamD;
    P(g, cx - 1, gableApexY + 2, 2, gableBaseY - gableApexY - 2, beam);
    P(g, cx - 1, gableApexY + 2, 1, gableBaseY - gableApexY - 2, beamL);
    var collarY = gableApexY + 14;
    var collHalf = Math.round((collarY - gableApexY) / (gableBaseY - gableApexY) * (wallW / 2));
    P(g, cx - collHalf, collarY, collHalf * 2 + 1, 2, beam);
    P(g, cx - collHalf, collarY, collHalf * 2 + 1, 1, beamL);
    P(g, cx - collHalf, collarY + 2, collHalf * 2 + 1, 1, beamD);
    linePx(g, cx, gableApexY + 3, wallX + 2, gableBaseY - 3, beam);
    linePx(g, cx, gableApexY + 4, wallX + 3, gableBaseY - 4, beamL);
    linePx(g, cx, gableApexY + 3, wallX + wallW - 3, gableBaseY - 3, beam);
    linePx(g, cx, gableApexY + 4, wallX + wallW - 4, gableBaseY - 4, beamL);
    /* horizontal beam at wall plate */
    P(g, wallX, gableBaseY - 2, wallW, 4, beam);
    P(g, wallX, gableBaseY - 2, wallW, 1, beamL);
    P(g, wallX, gableBaseY + 1, wallW, 1, beamD);
    /* round gable window */
    roundWindow(g, cx, 43, 6, lit, 'warm', frame);
    /* roof slopes flanking the gable */
    var rTop = 18, rBot = 58, halfInnerTop = 3, halfInnerBot = wallW / 2 + 1, thick = 9;
    for (var ry = rTop; ry <= rBot; ry++) {
      var rt = (ry - rTop) / (rBot - rTop);
      var inner = Math.round(halfInnerTop + (halfInnerBot - halfInnerTop) * rt);
      var outer = inner + Math.round(thick + rt * 2);
      var band = Math.floor((ry - rTop) / 4), by = (ry - rTop) % 4;
      var col = by === 0 ? roof.hi : (by === 1 ? roof.light : (by === 2 ? (band % 2 ? roof.main : roof.shade) : (band % 2 ? roof.shade : roof.dark)));
      var lxl = cx - outer, lxr = cx - inner - 1;
      var rxl = cx + inner + 1, rxr = cx + outer;
      P(g, lxl, ry, lxr - lxl + 1, 1, col);
      P(g, rxl, ry, rxr - rxl + 1, 1, col);
      if (by <= 1) {
        P(g, lxl + 2, ry, Math.max(1, Math.round((lxr - lxl) * 0.5)), 1, by === 0 ? roof.hi : roof.light);
        P(g, rxl, ry, Math.max(1, Math.round((rxr - rxl) * 0.35)), 1, by === 0 ? roof.hi : roof.light);
      }
      if (by === 2 || by === 3) {
        for (var sx = lxl + 3; sx < lxr - 1; sx += 5) P(g, sx, ry, 1, 1, roof.deep);
        for (var sx2 = rxl + 1; sx2 < rxr - 1; sx2 += 5) P(g, sx2, ry, 1, 1, roof.deep);
      }
      P(g, lxl, ry, 1, 1, roof.outline);
      P(g, lxr, ry, 1, 1, roof.outline);
      P(g, rxl, ry, 1, 1, roof.outline);
      P(g, rxr, ry, 1, 1, roof.outline);
      if (ry % 6 === 0) {
        P(g, lxl + 1, ry, 2, 1, roof.glow);
        P(g, rxr - 2, ry, 2, 1, roof.glow);
      }
    }
    /* eave fascias at the bottom of each slope */
    var eaveIn = halfInnerBot;
    var eaveOut = eaveIn + thick + 2;
    P(g, cx - eaveOut, rBot + 1, eaveOut - eaveIn, 4, roof.outline);
    P(g, cx + eaveIn, rBot + 1, eaveOut - eaveIn, 4, roof.outline);
    P(g, cx - eaveOut + 1, rBot + 1, eaveOut - eaveIn - 2, 1, tp.beamL);
    P(g, cx - eaveOut + 1, rBot + 2, eaveOut - eaveIn - 2, 1, tp.beam);
    P(g, cx + eaveIn + 1, rBot + 1, eaveOut - eaveIn - 2, 1, tp.beamL);
    P(g, cx + eaveIn + 1, rBot + 2, eaveOut - eaveIn - 2, 1, tp.beam);
    /* apex cap & wooden boss */
    P(g, cx - 16, 14, 33, 4, roof.outline);
    P(g, cx - 15, 14, 31, 2, roof.ridge);
    P(g, cx - 14, 14, 29, 1, roof.ridgeHi);
    discPx(g, cx, 16, 3, roof.outline);
    discPx(g, cx, 16, 2, '#b98f45');
    P(g, cx - 1, 15, 2, 1, '#ffe08a');
    /* short ridge finial */
    P(g, cx - 1, 8, 2, 7, '#3a251c');
    P(g, cx - 1, 8, 1, 6, '#8a5c3c');
    P(g, cx - 3, 9, 7, 1, '#3a251c');
    P(g, cx - 3, 9, 6, 1, '#c98b55');
    /* lower windows */
    var wy = 69, wh = 13;
    drawWindow(g, cx - 31, wy, 13, wh, lit, 'warm', frame, { curtains: true, sill: true, curtain: '#f1dfb2', curtainD: '#c9ab7c' });
    drawWindow(g, cx + 18, wy, 13, wh, lit, 'warm', frame, { curtains: true, sill: true, curtain: '#f1dfb2', curtainD: '#c9ab7c' });
    /* door */
    var dcol = { out: '#24161c', base: '#693a25', light: '#b5784a', hi: '#e8c48a', dark: '#3a2118', beam: tp.beam, beamL: tp.beamL, beamD: tp.beamD };
    drawDoor(g, cx, B, 9, 20, dcol, {
      frame: frame, panels: true, hinges: true, handle: 'ring',
      window: { w: 7, h: 5, y: 3, lit: lit, kind: 'warm' },
      stepPal: sp, stepHalf: 13
    });
    /* barrels on the right base */
    barrel(g, FR - 8, wallBottom, 11, 15, lit);
    barrel(g, FR - 1, wallBottom, 8, 10, lit);
    /* little tree/shrub by left base */
    grassTuft(g, FL - 1, wallBottom - 2, ['#ffe06a', '#ff7a9c']);
    /* lantern over the door */
    drawLantern(g, cx - 2, 59, 5, 9, lit);
    if (spec.signShow) hangingSign(g, spec, 'right', 36, spec.signIcon, spec.signTheme, lit, FR - 18);
  }

  function paintElder(g, spec, lit) {
    var cx = spec.cx, FL = spec.FL, FR = spec.FR, W = FR - FL;
    var FB = spec.FB, B = FB - 4, wallBottom = FB - 2;
    var tp = timberPalette(spec), sp = stonePalette(spec);
    var roof = spec.roofPal;
    var frame = spec.walls === 'stone' ? { out: sp.outline, beam: sp.dark, beamL: sp.light, beamD: sp.shade } : { out: tp.out, beam: tp.beam, beamL: tp.beamL, beamD: tp.beamD };
    /* crooked stone chimney */
    drawChimney(g, cx + 20, 22, 41, 10, { outline: '#2a2a1f', base: '#8f8a70', light: '#c2bc9c', hi: '#e8e1be', dark: '#5f5c4e', mortar: '#434238', style: 'stone' }, {});
    P(g, cx + 22, 12, 9, 11, '#2a2a1f');
    P(g, cx + 23, 12, 7, 10, '#9a9478');
    P(g, cx + 23, 12, 2, 10, '#c9c2a0');
    P(g, cx + 28, 13, 2, 9, '#6a6552');
    for (var my = 17; my < 22; my += 5) P(g, cx + 23, my, 7, 1, '#434238');
    P(g, cx + 20, 10, 13, 3, '#2a2a1f');
    P(g, cx + 21, 10, 11, 1, '#d5cfae');
    P(g, cx + 21, 12, 11, 1, '#6a6552');
    P(g, cx + 24, 14, 5, 2, 'rgba(20,18,20,0.35)');
    /* wall body */
    paintWall(g, FL + 7, 52, W - 14, wallBottom - 52, spec, { seed: 71 });
    foundation(g, FL + 5, wallBottom - 6, W - 10, 6, sp, 72);
    /* windows */
    var wy = 68, wh = 13;
    drawWindow(g, cx - 27, wy, 11, wh, lit, 'warm', frame, { curtains: true, sill: false, curtain: '#f5e8c2', curtainD: '#c9af80' });
    drawWindow(g, cx + 17, wy, 11, wh, lit, 'warm', frame, { curtains: true, sill: false, curtain: '#f5e8c2', curtainD: '#c9af80' });
    flowerBox(g, cx - 28, 84, 14, lit, ['#ffe06a', '#ff7a9c', '#fff3d4']);
    flowerBox(g, cx + 16, 84, 14, lit, ['#c08aff', '#ffe06a', '#9be38a']);
    /* door */
    var dcol = { out: '#2a211c', base: '#6d4b30', light: '#b98a58', hi: '#e8c995', dark: '#432d1e', beam: tp.beam, beamL: tp.beamL, beamD: tp.beamD };
    drawDoor(g, cx, B, 9, 22, dcol, {
      frame: frame, arch: true, panels: true, hinges: true, handle: 'ring',
      roundWindow: { r: 3, y: 5, lit: lit, kind: 'warm' },
      stepPal: sp, stepHalf: 12
    });
    /* old rune/moon on door */
    P(g, cx - 2, B - 7, 4, 1, '#ffe08a');
    P(g, cx + 1, B - 9, 1, 5, '#ffe08a');
    P(g, cx - 3, B - 8, 1, 1, '#fffbe8');
    /* thatched hat roof */
    thatchRoof(g, cx, 10, 57, 6, W / 2 + 8, roof, { seed: 7 });
    /* thatch brow & round dormer window */
    discPx(g, cx, 37, 10, roof.outline);
    discPx(g, cx, 37, 9, roof.dark);
    discPx(g, cx, 37, 8, roof.main);
    P(g, cx - 8, 30, 12, 1, roof.hi);
    roundWindow(g, cx, 37, 6, lit, 'warm', frame);
    /* little thatch feathers around the dormer */
    for (var a = -8; a <= 8; a += 4) {
      P(g, cx + a, 26 - (Math.abs(a) < 4 ? 1 : 0), 3, 3, a < 0 ? roof.light : roof.shade);
    }
    /* ivy climbing the left wall and thatch edge */
    var ivy = [[FL + 5, 88], [FL + 6, 84], [FL + 4, 80], [FL + 7, 76], [FL + 5, 72], [FL + 8, 68], [FL + 6, 64], [FL + 9, 60], [FL + 7, 56], [FL + 11, 53]];
    for (var i = 0; i < ivy.length; i++) {
      var ix = ivy[i][0], iy = ivy[i][1];
      P(g, ix, iy, 3, 3, i % 2 ? '#2f7a52' : '#1f5c45');
      P(g, ix, iy, 2, 1, '#57ad6c');
      if (i % 3 === 0) P(g, ix + 1, iy + 1, 1, 1, i % 2 ? '#fff3a4' : '#ff7a9c');
      if (i % 2 === 0) P(g, ix + 2, iy - 1, 1, 2, '#3f9c56');
    }
    /* mushrooms and moss at the base */
    function mushroom(x, y, cap) {
      P(g, x + 1, y + 2, 2, 3, '#f0e6cc');
      P(g, x, y, 4, 2, cap);
      P(g, x + 1, y - 1, 2, 1, '#ff9a8a');
      P(g, x + 1, y, 1, 1, '#fffbe8');
    }
    mushroom(FL + 2, wallBottom - 4, '#c24a3a');
    mushroom(FR - 9, wallBottom - 4, '#b9783a');
    grassTuft(g, FL - 1, wallBottom - 2, ['#ffe06a', '#ff7a9c']);
    grassTuft(g, FR - 8, wallBottom - 2, ['#c08aff', '#fff8e8']);
    /* lantern on the left wall edge */
    drawLantern(g, FL + 7, 67, 5, 9, lit);
    if (spec.signShow) hangingSign(g, spec, 'left', 34, spec.signIcon, spec.signTheme, lit, FL + 11);
  }

  function paintWarehouse(g, spec, lit) {
    var cx = spec.cx, FL = spec.FL, FR = spec.FR, W = FR - FL;
    var FB = spec.FB, B = FB - 4, wallBottom = FB - 2;
    var tp = timberPalette(spec), sp = stonePalette(spec);
    var roof = spec.roofPal;
    var frame = spec.walls === 'stone' ? { out: sp.outline, beam: sp.dark, beamL: sp.light, beamD: sp.shade } : { out: tp.out, beam: tp.beam, beamL: tp.beamL, beamD: tp.beamD };
    /* wall body */
    paintWall(g, FL + 2, 52, W - 4, wallBottom - 52, spec, { seed: 81 });
    foundation(g, FL + 1, wallBottom - 6, W - 2, 6, sp, 82);
    /* windows */
    var wy = 67, wh = 13;
    drawWindow(g, cx - 33, wy, 13, wh, lit, 'warm', frame, { curtains: false, sill: true, bars: false });
    drawWindow(g, cx + 20, wy, 13, wh, lit, 'warm', frame, { curtains: false, sill: true, bars: false });
    /* cargo door */
    var dcol = { out: '#261a18', base: '#7f5a3e', light: '#bd8f5e', hi: '#e3bc8a', dark: '#4b3328', beam: '#5a3f2c', beamL: '#a57a4e', beamD: '#33231c' };
    drawDoor(g, cx, B, 11, 21, dcol, {
      frame: frame, double: true, brace: true, braceColor: '#3e465c', braceHi: '#6d7b95',
      handle: 'double', hinges: false, panels: false, stepPal: sp, stepHalf: 15,
      cols: ['#7f5a3e', '#8d6546', '#72513a', '#98704c', '#6b4a35']
    });
    P(g, cx - 2, B - 20, 4, 20, '#2c1e1c');
    /* sliding track and rollers above cargo door */
    P(g, cx - 17, B - 27, 35, 3, IRON.outline);
    P(g, cx - 16, B - 27, 33, 1, IRON.light);
    P(g, cx - 16, B - 26, 33, 1, IRON.dark);
    discPx(g, cx - 12, B - 25, 2, IRON.outline);
    discPx(g, cx - 12, B - 25, 1, IRON.hi);
    discPx(g, cx + 12, B - 25, 2, IRON.outline);
    discPx(g, cx + 12, B - 25, 1, IRON.hi);
    /* gambrel roof */
    shingleRoof(g, cx, 16, 54, 11, W / 2 + 5, roof, {
      rowH: 4, seed: 8,
      profile: function (t) {
        if (t < 0.3) {
          var u = t / 0.3;
          return 11 + 20 * (u * u * (3 - 2 * u));
        }
        var v = (t - 0.3) / 0.7;
        return 31 + 14 * (v * v * (3 - 2 * v));
      },
      fasciaColor: tp.beam, fasciaLight: tp.beamL, fasciaDark: tp.beamD, corbels: false
    });
    /* cupola */
    P(g, cx - 9, 10, 19, 11, '#241a1c');
    P(g, cx - 8, 11, 17, 9, tp.plaster || '#f0e0bc');
    P(g, cx - 8, 11, 17, 1, tp.beamL || '#8a5c3c');
    P(g, cx - 8, 11, 2, 9, tp.beam || '#5a3a2c');
    P(g, cx + 6, 11, 2, 9, tp.beamD || '#3a231c');
    for (var lv = 14; lv < 19; lv += 2) P(g, cx - 5, lv, 11, 1, '#3a2a2c');
    P(g, cx - 6, 12, 13, 1, tp.beam || '#5a3a2c');
    /* tiny cupola roof */
    for (var cy2 = 5; cy2 <= 10; cy2++) {
      var ch = Math.round((cy2 - 5) * 2.3) + 2;
      P(g, cx - ch - 1, cy2, ch * 2 + 3, 1, roof.outline);
      P(g, cx - ch, cy2, ch * 2 + 1, 1, cy2 % 3 === 0 ? roof.light : (cy2 % 3 === 1 ? roof.main : roof.dark));
      P(g, cx - ch, cy2, 2, 1, roof.hi);
    }
    P(g, cx - 13, 10, 27, 2, roof.outline);
    P(g, cx - 12, 10, 25, 1, roof.ridge);
    /* vane pole (flag is animated dynamically) */
    P(g, cx, 1, 2, 5, '#3a251c');
    P(g, cx, 1, 1, 4, '#b98b58');
    P(g, cx - 4, 3, 9, 1, '#3a251c');
    P(g, cx - 4, 3, 5, 1, '#d5a66c');
    /* hoist boom on right */
    var boomX0 = cx + 17, boomY = 27;
    var boomX1 = Math.min(spec.artW - 8, FR + 8);
    /* support strut */
    linePx(g, cx + 20, boomY + 12, boomX1 - 8, boomY + 2, '#3a251c');
    linePx(g, cx + 21, boomY + 12, boomX1 - 8, boomY + 3, '#8a5c3c');
    P(g, boomX0 - 3, boomY + 8, 5, 6, '#24161c');
    P(g, boomX0 - 2, boomY + 9, 3, 4, '#8a5c3c');
    /* beam */
    P(g, boomX0, boomY, boomX1 - boomX0 + 1, 5, '#24161c');
    P(g, boomX0 + 1, boomY + 1, boomX1 - boomX0 - 2, 3, '#8a5c3c');
    P(g, boomX0 + 1, boomY + 1, boomX1 - boomX0 - 2, 1, '#d5a66c');
    P(g, boomX0 + 1, boomY + 3, boomX1 - boomX0 - 2, 1, '#5a3520');
    P(g, boomX1, boomY, 3, 5, '#24161c');
    P(g, boomX1, boomY + 1, 2, 3, '#8a5c3c');
    /* pulley */
    var px = boomX1 - 5;
    linePx(g, px, boomY + 5, px, boomY + 8, '#3a251c');
    linePx(g, px, boomY + 5, px, boomY + 8, '#c9a46a');
    discPx(g, px, boomY + 11, 4, '#1c1420');
    discPx(g, px, boomY + 11, 3, '#b98b58');
    discPx(g, px, boomY + 11, 2, '#3e465c');
    P(g, px - 2, boomY + 9, 2, 2, '#8a5c3c');
    P(g, px, boomY + 11, 1, 1, '#ffd05a');
    /* rope to hanging crate */
    var crateCX = px; /* crate centre under pulley */
    P(g, crateCX - 1, boomY + 14, 2, 7, '#c9a46a');
    P(g, crateCX - 1, boomY + 14, 1, 6, '#e9d3a0');
    for (var ry2 = boomY + 16; ry2 < boomY + 21; ry2 += 3) P(g, crateCX, ry2, 1, 1, '#7a5a3a');
    var crW = 12, crH = 13, crX = crateCX - 6, crY = boomY + 20;
    crate(g, crX, crY, crW, crH, 3);
    P(g, crateCX - 2, crY - 2, 4, 2, '#3a251c');
    P(g, crateCX - 1, crY - 2, 2, 1, '#e9d3a0');
    P(g, crX + 2, crY + 3, 2, 1, '#5a3520');
    P(g, crX + 7, crY + 8, 2, 1, '#5a3520');
    /* base crates at left */
    crate(g, FL - 5, wallBottom - 9, 12, 10, 1);
    crate(g, FL - 2, wallBottom - 17, 8, 8, 2);
    barrel(g, FR - 9, wallBottom, 11, 13, lit);
    /* hanging lantern by the right eave */
    drawLantern(g, FR - 6, 59, 5, 9, lit);
    if (spec.signShow) hangingSign(g, spec, 'left', 34, spec.signIcon, spec.signTheme, lit, FL + 9);
  }

  function paintFisher(g, spec, lit) {
    var cx = spec.cx, FL = spec.FL, FR = spec.FR, W = FR - FL;
    var FB = spec.FB, B = FB - 4, wallBottom = FB - 2;
    var tp = timberPalette(spec), sp = stonePalette(spec);
    var roof = spec.roofPal;
    var frame = spec.walls === 'stone' ? { out: sp.outline, beam: sp.dark, beamL: sp.light, beamD: sp.shade } : { out: tp.out, beam: tp.beam, beamL: tp.beamL, beamD: tp.beamD };
    /* small iron stove pipe on left */
    drawChimney(g, cx - 24, 16, 38, 7, { outline: '#19202b', base: '#3f4d5e', light: '#7c92a6', hi: '#c5d6e2', dark: '#26303f', mortar: '#1d2632', style: 'stone' }, { band: 22 });
    P(g, cx - 26, 14, 11, 2, '#19202b');
    P(g, cx - 25, 14, 9, 1, '#8aa2b6');
    /* wall */
    paintWall(g, FL + 5, 54, W - 10, wallBottom - 54, spec, { seed: 91 });
    foundation(g, FL + 4, wallBottom - 6, W - 8, 6, sp, 92);
    /* windows */
    var wy = 68, wh = 13;
    drawWindow(g, cx - 32, wy, 13, wh, lit, 'warm', frame, { curtains: true, sill: false, curtain: '#e4f0ec', curtainD: '#96b1bb', curtainL: '#ffffff' });
    drawWindow(g, cx + 19, wy, 13, wh, lit, 'warm', frame, { curtains: true, sill: false, curtain: '#e4f0ec', curtainD: '#96b1bb', curtainL: '#ffffff' });
    flowerBox(g, cx - 33, 84, 16, lit, ['#8fd8ff', '#fff3d4', '#ffe06a']);
    flowerBox(g, cx + 18, 84, 16, lit, ['#8fd8ff', '#ffd0dc', '#fff3d4']);
    /* door */
    var dcol = { out: '#14232e', base: '#3f6f86', light: '#7fb0c4', hi: '#c9e6ee', dark: '#28495c', beam: tp.beam, beamL: tp.beamL, beamD: tp.beamD };
    drawDoor(g, cx, B, 9, 21, dcol, {
      frame: frame, panels: true, hinges: true, handle: 'rope',
      roundWindow: { r: 3, y: 6, lit: lit, kind: 'cool' },
      stepPal: sp, stepHalf: 13
    });
    /* roof */
    shingleRoof(g, cx, 12, 56, 9, W / 2 + 5, roof, { rowH: 3, seed: 6, fasciaColor: tp.beam, fasciaLight: tp.beamL, fasciaDark: tp.beamD });
    /* porthole */
    var portholeFrame = { out: '#14232e', beam: '#b98f45', beamL: '#ffe08a', beamD: '#6a4a22' };
    roundWindow(g, cx, 34, 7, lit, 'warm', portholeFrame);
    /* four bolts around the porthole */
    [[-10, 0], [10, 0], [0, -10], [0, 10]].forEach(function (o) {
      P(g, cx + o[0] - 1, 34 + o[1] - 1, 2, 2, '#2c241c');
      P(g, cx + o[0] - 1, 34 + o[1] - 1, 1, 1, '#ffe08a');
    });
    /* mast and dynamic pennant pole */
    P(g, cx - 1, 1, 2, 12, '#2c1e1c');
    P(g, cx - 1, 1, 1, 11, '#c9a46a');
    P(g, cx - 2, 0, 4, 2, '#b98f45');
    P(g, cx - 1, 0, 2, 1, '#fff4bf');
    /* draped fishing net on the right roof edge */
    (function () {
      var netBase = cx + Math.round(W / 2);
      var x0 = netBase - 12, x1 = netBase + 9, y0 = 46, y1 = 65;
      for (var yy = y0; yy <= y1; yy++) {
        var t = (yy - y0) / (y1 - y0);
        var xl = Math.round(x0 + (1 - t) * 5);
        var xr = Math.round(x1 - Math.abs(t - 0.45) * 14);
        for (var xx = xl; xx <= xr; xx++) {
          var a = ((xx + yy) % 4) === 0;
          var b = ((xx - yy + 400) % 4) === 0;
          if (a || b) {
            P(g, xx, yy, 1, 1, (a && b) ? '#f4e4c0' : (a ? '#d9c08c' : '#b79a68'));
          }
        }
      }
      /* floats on the net */
      var fcols = ['#ff8f3c', '#f4e4c0', '#e25a46', '#ff8f3c'];
      var fl = [[6, 49], [14, 55], [10, 59], [17, 62]];
      fl.forEach(function (o, fi) {
        var fx = x0 + o[0], fy = o[1];
        P(g, fx - 1, fy - 1, 4, 4, '#2a1c18');
        P(g, fx, fy, 2, 2, fcols[fi]);
        P(g, fx, fy, 1, 1, '#fff3d4');
      });
    })();
    /* hanging buoy under the left eave */
    P(g, FL - 3, 50, 1, 9, '#c9a46a');
    P(g, FL - 4, 58, 9, 9, '#2a1c18');
    P(g, FL - 3, 59, 7, 7, '#d9c08c');
    P(g, FL - 3, 59, 7, 3, '#e25a46');
    P(g, FL - 3, 62, 7, 1, '#f4e4c0');
    P(g, FL - 2, 60, 2, 1, '#ffb15c');
    P(g, FL - 2, 64, 1, 1, '#fffbe8');
    /* fish crate at left base */
    crate(g, FL + 2, wallBottom - 9, 14, 10, 4);
    var fishCols = ['#8fb8c8', '#c9dbe4', '#6f9fb4'];
    for (var fi = 0; fi < 3; fi++) {
      var fx = FL + 4 + fi * 4;
      P(g, fx, wallBottom - 12, 3, 3, '#1c2a34');
      P(g, fx + 1, wallBottom - 11, 4, 2, fishCols[fi]);
      P(g, fx + 1, wallBottom - 11, 2, 1, '#e4f2f6');
      P(g, fx + 4, wallBottom - 12, 2, 1, fishCols[fi]);
      P(g, fx + 4, wallBottom - 10, 2, 1, fishCols[fi]);
      P(g, fx, wallBottom - 12, 1, 1, '#ffd05a');
    }
    /* rope coil right base */
    ropeCoil(g, FR - 3, wallBottom - 3, lit);
    /* door lantern */
    drawLantern(g, cx - 17, 67, 5, 9, lit);
    if (spec.signShow) hangingSign(g, spec, 'right', 34, spec.signIcon, spec.signTheme, lit, FR - 18);
  }

  function paintStall(g, spec, lit) {
    var cx = spec.cx, FL = spec.FL, FR = spec.FR, W = FR - FL;
    var FB = spec.FB, wallBottom = FB - 2;
    var tp = timberPalette(spec), sp = stonePalette(spec);
    var roof = spec.roofPal;
    /* back drop and shelving */
    P(g, FL + 8, 55, W - 16, wallBottom - 56, '#251c26');
    P(g, FL + 9, 56, W - 18, wallBottom - 58, '#43323c');
    /* back cloth stripes */
    for (var bx = FL + 10; bx < FR - 10; bx += 8) {
      P(g, bx, 57, 3, 28, '#57414a');
      P(g, bx + 3, 57, 5, 28, '#3c2e37');
    }
    /* shelves with wares */
    for (var si = 0; si < 3; si++) {
      var sy = 64 + si * 10;
      P(g, FL + 10, sy, W - 20, 2, '#2a1c18');
      P(g, FL + 10, sy, W - 20, 1, '#8a5c3c');
      for (var sx = FL + 12; sx < FR - 12; sx += 5) {
        var kind = Math.floor(hash(sx, sy, 33) * 5);
        if (kind === 0) { P(g, sx, sy - 4, 3, 4, '#b9763c'); P(g, sx, sy - 4, 2, 1, '#f0c07a'); P(g, sx, sy - 2, 3, 1, '#7c4b28'); }
        else if (kind === 1) { P(g, sx, sy - 5, 2, 5, '#5f9a6e'); P(g, sx, sy - 6, 1, 2, '#d8ffd0'); P(g, sx, sy - 3, 1, 2, '#8fe08a'); }
        else if (kind === 2) { P(g, sx, sy - 4, 3, 4, '#8a5a36'); P(g, sx, sy - 5, 2, 2, '#c98b55'); P(g, sx, sy - 3, 1, 1, '#ffe06a'); }
        else if (kind === 3) { P(g, sx, sy - 4, 3, 4, '#a85a78'); P(g, sx, sy - 5, 2, 1, '#e0a0b8'); }
        else { P(g, sx, sy - 3, 2, 3, '#c89a5a'); P(g, sx + 1, sy - 4, 1, 1, '#fff3d4'); }
      }
    }
    /* depth shadow behind counter */
    P(g, FL + 8, 55, W - 16, 3, 'rgba(12,10,20,0.35)');
    /* back posts */
    function post(x, yTop, yBot, w) {
      P(g, x, yTop, w, yBot - yTop, '#24161a');
      P(g, x + 1, yTop + 1, w - 2, yBot - yTop - 2, '#8a5c3c');
      P(g, x + 1, yTop + 1, 2, yBot - yTop - 2, '#c98b55');
      P(g, x + w - 2, yTop + 1, 1, yBot - yTop - 2, '#5a3520');
      for (var gy = yTop + 6; gy < yBot - 2; gy += 9) P(g, x + 2, gy, 1, 3, '#5a3520');
    }
    post(FL + 10, 50, 92, 4);
    post(FR - 14, 50, 92, 4);
    /* front posts */
    post(FL + 2, 54, 94, 5);
    post(FR - 7, 54, 94, 5);
    /* diagonal braces */
    linePx(g, FL + 4, 62, FL + 12, 70, '#24161a');
    linePx(g, FL + 5, 62, FL + 13, 70, '#8a5c3c');
    linePx(g, FR - 4, 62, FR - 12, 70, '#24161a');
    linePx(g, FR - 5, 62, FR - 13, 70, '#8a5c3c');
    /* counter segments left/right with central walkway */
    var counterY = 70, counterBottom = 94;
    function counter(x0, x1, stoneMode) {
      /* front face */
      if (stoneMode) {
        stoneWall(g, x0 + 1, counterY + 4, x1 - x0 - 2, counterBottom - counterY - 5, sp, 88);
      } else {
        for (var bx2 = x0 + 1, i = 0; bx2 < x1 - 1; bx2 += 4, i++) {
          var c = i % 2 ? '#8a5c3c' : '#a06f44';
          P(g, bx2, counterY + 4, Math.min(4, x1 - 1 - bx2), counterBottom - counterY - 5, c);
          P(g, bx2, counterY + 4, 1, counterBottom - counterY - 5, '#5a3520');
          P(g, bx2 + 1, counterY + 5, 1, counterBottom - counterY - 7, '#d5a66c');
        }
        P(g, x0 + 1, counterY + 4, x1 - x0 - 2, 1, '#5a3520');
        P(g, x0 + 1, counterBottom - 4, x1 - x0 - 2, 3, '#4a2e20');
        P(g, x0 + 1, counterBottom - 4, x1 - x0 - 2, 1, '#b07a4a');
      }
      /* counter top */
      P(g, x0, counterY, x1 - x0 + 1, 5, '#2a1a18');
      P(g, x0 + 1, counterY, x1 - x0 - 1, 2, '#d5a66c');
      P(g, x0 + 1, counterY, x1 - x0 - 1, 1, '#f0c68c');
      P(g, x0 + 1, counterY + 2, x1 - x0 - 1, 2, '#a06b3e');
      P(g, x0 + 1, counterY + 4, x1 - x0 - 1, 1, '#6a4029');
      P(g, x0, counterY, 1, 5, '#1c1218');
      P(g, x1, counterY, 1, 5, '#1c1218');
      P(g, x0 + 4, counterY + 3, 2, 1, '#8a5a36');
      P(g, x1 - 6, counterY + 3, 2, 1, '#8a5a36');
    }
    counter(FL + 2, cx - 10, spec.walls === 'stone');
    counter(cx + 10, FR - 2, spec.walls === 'stone');
    /* central walkway threshold and mat */
    P(g, cx - 10, 91, 21, 4, '#2a1a18');
    P(g, cx - 9, 92, 19, 2, '#b98b58');
    P(g, cx - 8, 92, 17, 1, '#e8b77c');
    P(g, cx - 6, 93, 13, 1, '#7a4e30');
    P(g, cx - 4, 86, 9, 5, '#5a3a2c');
    P(g, cx - 3, 87, 7, 3, '#c98b55');
    P(g, cx - 2, 88, 5, 1, '#ffe06a');
    P(g, cx - 4, 85, 9, 1, '#2a1a18');
    /* goods on left counter */
    /* produce crate */
    P(g, FL + 4, 65, 12, 5, '#2a1a18');
    P(g, FL + 5, 65, 10, 4, '#b88452');
    P(g, FL + 5, 65, 10, 1, '#e8b77c');
    P(g, FL + 5, 66, 1, 3, '#d5a66c');
    var produce = ['#e2544a', '#7fc25a', '#f0b94a', '#e2544a', '#c87ad8', '#7fc25a'];
    for (var pi = 0; pi < 6; pi++) {
      var px = FL + 6 + (pi % 3) * 3;
      var py = 63 + Math.floor(pi / 3) * 2;
      P(g, px, py, 2, 2, produce[pi]);
      P(g, px, py, 1, 1, '#fff0a0');
    }
    /* bottles cluster */
    var bottleDefs = [[0, 0, '#5f9a6e'], [3, -1, '#d9a43c'], [6, 0, '#b06ad0'], [9, 0, '#4f8fb8']];
    bottleDefs.forEach(function (b) {
      var bx3 = FL + 19 + b[0], by3 = 64 + b[1];
      P(g, bx3, by3, 3, 6, '#1f1a1c');
      P(g, bx3 + 1, by3 - 1, 1, 2, '#1f1a1c');
      P(g, bx3 + 1, by3, 1, 6, b[2]);
      P(g, bx3 + 1, by3, 1, 2, '#fff4c4');
      P(g, bx3 + 2, by3 + 1, 1, 4, mixHex(b[2], '#ffffff', 0.4));
      P(g, bx3 + 1, by3 - 2, 1, 1, '#c98b55');
    });
    /* hanging dried herbs left */
    P(g, FL + 14, 56, 1, 5, '#c9a46a');
    P(g, FL + 12, 60, 5, 4, '#5a8f5a');
    P(g, FL + 13, 60, 2, 4, '#8fc27a');
    P(g, FL + 11, 63, 1, 2, '#3f7a4a');
    P(g, FL + 16, 63, 1, 2, '#3f7a4a');
    /* hanging garlic/onion braid right */
    P(g, FR - 13, 56, 1, 5, '#c9a46a');
    for (var gi = 0; gi < 3; gi++) {
      P(g, FR - 15 + (gi % 2) * 2, 60 + gi * 3, 3, 3, '#e8d8a8');
      P(g, FR - 15 + (gi % 2) * 2, 60 + gi * 3, 2, 1, '#fffbe8');
      P(g, FR - 14 + (gi % 2) * 2, 62 + gi * 3, 1, 1, '#a88a5c');
    }
    /* goods on right counter: steaming pot, bowls, herbs */
    P(g, cx + 14, 67, 11, 3, '#1d1a20');
    P(g, cx + 15, 65, 9, 4, '#3d465c');
    P(g, cx + 15, 65, 9, 1, '#8b98ac');
    P(g, cx + 16, 66, 2, 2, '#6d7b95');
    P(g, cx + 23, 67, 1, 2, '#242938');
    P(g, cx + 12, 66, 3, 2, '#242938');
    P(g, cx + 24, 66, 3, 2, '#242938');
    P(g, cx + 18, 64, 4, 2, '#b98b58');
    P(g, cx + 19, 64, 2, 1, '#f0c68c');
    /* bowls stack and cups on the right counter */
    for (var bi2 = 0; bi2 < 3; bi2++) {
      P(g, cx + 26, 68 - bi2 * 2, 6, 2, '#2a1a18');
      P(g, cx + 27, 68 - bi2 * 2, 4, 1, bi2 % 2 ? '#e8d8b0' : '#c96a4a');
    }
    P(g, cx + 33, 67, 3, 3, '#2a1a18');
    P(g, cx + 34, 67, 1, 2, '#e8d8b0');
    P(g, cx + 35, 68, 1, 2, '#c98b55');
    /* small sign plaque over counter? kept prominent on top */
    /* awning */
    var awnTop = 36, awnBot = 57;
    var halfTop = Math.min(W / 2 + 4, 38), halfBot = W / 2 + 8;
    var cream = '#f4e6c4', creamD = '#d2bd8e';
    for (var ay = awnTop; ay <= awnBot; ay++) {
      var at = (ay - awnTop) / (awnBot - awnTop);
      var ah = Math.round(halfTop + (halfBot - halfTop) * at);
      var xl = cx - ah, xr = cx + ah;
      P(g, xl, ay, xr - xl + 1, 1, ay === awnTop ? roof.hi : roof.outline);
      for (var bx4 = xl; bx4 <= xr; bx4 += 6) {
        var bIdx = Math.floor((bx4 - xl) / 6);
        var col = bIdx % 2 ? cream : roof.main;
        if (ay === awnTop) col = bIdx % 2 ? '#fffbe8' : roof.hi;
        else if (ay >= awnBot - 1) col = bIdx % 2 ? creamD : roof.shade;
        else if (ay < awnTop + 4 && bIdx % 2 === 0) col = roof.light;
        P(g, bx4, ay, Math.min(6, xr - bx4 + 1), 1, col);
      }
      P(g, xl, ay, 1, 1, roof.outline);
      P(g, xr, ay, 1, 1, roof.outline);
    }
    /* awning scalloped valance */
    for (var vx = cx - halfBot + 1; vx <= cx + halfBot - 1; vx += 8) {
      var vb = Math.floor((vx - (cx - halfBot)) / 8) % 2;
      var vc = vb ? cream : roof.main;
      var vcd = vb ? creamD : roof.shade;
      var vw = Math.min(8, cx + halfBot - vx);
      P(g, vx, awnBot + 1, vw, 3, vcd);
      P(g, vx, awnBot + 1, vw, 1, vc);
      if (vw >= 6) { P(g, vx + 1, awnBot + 4, vw - 2, 2, vcd); P(g, vx + 2, awnBot + 6, vw - 4, 1, roof.outline); }
      P(g, vx, awnBot, 1, 4, roof.outline);
      P(g, vx + 3, awnBot + 2, 2, 1, vb ? '#fffbe8' : roof.light);
    }
    P(g, cx - halfBot, awnBot + 1, halfBot * 2 + 1, 1, roof.outline);
    /* hanging lanterns at awning tips */
    var stallRightLantern = spec.artW - 16;
    function lanternBracket(x, y) {
      P(g, x + 2, y, 1, 2, '#24161a');
      drawLantern(g, x, y + 2, 5, 9, lit);
    }
    lanternBracket(10, 57);
    lanternBracket(stallRightLantern, 57);
    /* top sign, mounted above the awning peak */
    if (spec.signShow) {
      var sbx = cx - 9, sby = 17;
      /* supports */
      P(g, cx - 6, sby + 17, 2, 6, '#24161a');
      P(g, cx + 4, sby + 17, 2, 6, '#24161a');
      P(g, cx - 6, sby + 17, 1, 5, '#c98b55');
      P(g, cx + 4, sby + 17, 1, 5, '#c98b55');
      drawSignBoard(g, sbx, sby, spec.signIcon, spec.signTheme, lit);
    }
  }

  function paintStatic(g, spec, lit) {
    paintShadow(g, spec);
    switch (spec.style) {
      case 'cottage': paintCottage(g, spec, lit); break;
      case 'inn': paintInn(g, spec, lit); break;
      case 'apothecary': paintApothecary(g, spec, lit); break;
      case 'smith': paintSmith(g, spec, lit); break;
      case 'temple': paintTemple(g, spec, lit); break;
      case 'tavern': paintTavern(g, spec, lit); break;
      case 'elder': paintElder(g, spec, lit); break;
      case 'warehouse': paintWarehouse(g, spec, lit); break;
      case 'fisher': paintFisher(g, spec, lit); break;
      case 'stall': paintStall(g, spec, lit); break;
      default: break;
    }
  }

  function paintAmbient(g, spec, t, lit) {
    var amb = spec.amb;
    var i;
    for (i = 0; i < amb.smoke.length; i++) {
      drawSmokeAt(g, amb.smoke[i].x, amb.smoke[i].y, t, amb.smoke[i].seed || i, amb.smoke[i].rise, !!amb.smoke[i].heavy);
    }
    for (i = 0; i < amb.steam.length; i++) {
      drawSteam(g, amb.steam[i], t, i);
    }
    if (amb.forge) drawAmbientForge(g, amb.forge, t);
    for (i = 0; i < amb.sparks.length; i++) {
      drawAmbientSparkles(g, amb.sparks[i], t, i + 3);
    }
    for (i = 0; i < amb.sparkles.length; i++) {
      drawAmbientSparkles(g, amb.sparkles[i], t, i + 11);
    }
    for (i = 0; i < amb.flames.length; i++) {
      drawAmbientFlame(g, amb.flames[i], t, i);
    }
    for (i = 0; i < amb.lanterns.length; i++) {
      drawAmbientLantern(g, amb.lanterns[i], t, i);
    }
    for (i = 0; i < amb.flags.length; i++) {
      drawFlag(g, amb.flags[i], t, i);
    }
    for (i = 0; i < amb.motes.length; i++) {
      drawMotes(g, amb.motes[i], t, i);
    }
  }

  /* ------------------------------------------------------------------ */
  /*  static sheet cache                                                 */
  /* ------------------------------------------------------------------ */
  var sheetCache = {};
  var sheetCount = 0;

  function makeSheet(w, h) {
    if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return null;
    try {
      var c = document.createElement('canvas');
      c.width = w; c.height = h;
      var g = c.getContext && c.getContext('2d');
      if (!g || typeof g.fillRect !== 'function') return null;
      return { canvas: c, ctx: g };
    } catch (err) { return null; }
  }

  function getSheet(spec, lit, key) {
    if (sheetCache[key]) return sheetCache[key];
    var sh = makeSheet(spec.artW, spec.artH);
    if (!sh) return null;
    try {
      paintStatic(sh.ctx, spec, lit);
    } catch (err) {
      return null;
    }
    if (sheetCount > 160) { sheetCache = {}; sheetCount = 0; }
    sheetCache[key] = sh.canvas;
    sheetCount++;
    return sh.canvas;
  }

  /* ------------------------------------------------------------------ */
  /*  public API                                                         */
  /* ------------------------------------------------------------------ */
  function building(ctx, b, doorXpx, doorYpx, t, lit) {
    if (!ctx || !b || typeof b !== 'object') return false;
    var style = String(b.style || '').toLowerCase();
    if (!style || style === 'gate' || !VALID[style]) return false;
    var spec = makeSpec(b, style);
    var dx = Math.round(num(doorXpx, 0));
    var dy = Math.round(num(doorYpx, 0));
    var footL = dx - spec.doorCol * TS;
    var footT = dy - spec.doorRow * TS;
    var ax = footL - SIDE;
    var ay = footT - TOP;
    t = +t || 0;
    lit = !!lit;
    var key = spec.cacheKey + (lit ? '|1' : '|0');
    var sheet = getSheet(spec, lit, key);
    ctx.save();
    if (sheet) {
      var ok = true;
      try { ctx.drawImage(sheet, ax, ay); } catch (err) { ok = false; }
      if (!ok) {
        ctx.save();
        ctx.translate(ax, ay);
        paintStatic(ctx, spec, lit);
        ctx.restore();
      }
    } else {
      ctx.save();
      ctx.translate(ax, ay);
      paintStatic(ctx, spec, lit);
      ctx.restore();
    }
    ctx.save();
    ctx.translate(ax, ay);
    paintAmbient(ctx, spec, t, lit);
    ctx.restore();
    ctx.restore();
    return true;
  }

  function prop(ctx, ev, x, y, t, lit) {
    var tp = (typeof window !== 'undefined' && window.TownProps) ? window.TownProps : null;
    if (!tp || typeof tp.prop !== 'function') return false;
    var r = tp.prop(ctx, ev, x, y, t, lit);
    return r === undefined ? false : !!r;
  }

  function npc(ctx, ev, x, y, t, lit) {
    var tp = (typeof window !== 'undefined' && window.TownProps) ? window.TownProps : null;
    if (!tp || typeof tp.npc !== 'function') return false;
    var r = tp.npc(ctx, ev, x, y, t, lit);
    return r === undefined ? false : !!r;
  }

  window.SettlementArt = {
    building: building,
    prop: prop,
    npc: npc
  };
})();
