/* Tower of Tides — WorldMap
   Classic script. Exposes window.WorldMap.

   WorldMap.draw(ctx, g, x, y, facing, step, t)   wild + tower floors f1..f5
   WorldMap.tile(g, x, y) -> "wall" | "floor" | "woods" | "road" | action
   WorldMap.spawn(map, side) -> { x, y }          side: "south" | "north"
   WorldMap.events(g) -> [{ x, y, action }]       active actions incl. exits

   The village is drawn by FieldArt; this file only owns wild, f1..f5.      */
(function (root) {
  'use strict';

  var TS = 16, VIEW_W = 256, VIEW_H = 240;

  /* ------------------------------------------------------------------ *
   *  Raster helpers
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
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    var dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    var sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, err = dx + dy;
    for (var i = 0; i < 260; i++) {
      P(g, x0, y0, 1, 1, c);
      if (x0 === x1 && y0 === y1) break;
      var e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  function canCanvas() {
    return typeof document !== 'undefined' && document && typeof document.createElement === 'function';
  }
  function flagsOf(g) { return (g && g.flags) || {}; }
  function flag(g, k) { var f = flagsOf(g); return !!f[k]; }

  /* ------------------------------------------------------------------ *
   *  Map data
   *  Grid legend
   *    '#' wall        '.' floor        ',' grass/ivy floor
   *    ':' road/path   '=' bridge/wood   'r' red carpet
   *    'w' woods floor 'S' sand floor   'h' shrine paving
   *    'M' mountain    'T' tree         't' bush
   *    'R' boulder     'X' tower wall   'p' pillar
   *    '~' river       's' sea          'f' flooded floor (f2)
   *    'G' gate (f2/f3) 'V' crystal cluster 'o' reflecting pool
   *    'v' vat (f4)    'x' reactor (f4) 'b' bunk (f3)
   *    'd' dummy (f3)
   * ------------------------------------------------------------------ */
  var MAP_DEFS = {
    wild: {
      id: 'wild', theme: 'wild', w: 24, h: 30, gateFlag: null,
      spawn: { south: { x: 12, y: 28 }, north: { x: 12, y: 2 } },
      rows: [
        'MMMMMMMMMXXXXXXMMMMMMMMM',
        'MMMMMMMMMXXX.XXMMMMMMMMM',
        'MMMMMMMMMM::::MMMMMMMMMM',
        'MMMMMMMMMMM::MMMMMMMMMMM',
        'MMMMMMMMM:::::MMMMMMMMMM',
        'MMMMMMMMM::MMMMMMMMMMMMM',
        'MMMMMMMMM::::MMMMMMMMMMM',
        'MMMMMMMMMMM::MMMMMMMMMMM',
        'MMMMMMMMM:::::::MMMMMMMM',
        'MMMMMMMMMMM::MMMMMMMMMMM',
        'MMMRMMMMMMM::MMMMMMRMMMM',
        'MMMMMMMMMM::::MMMMMMMMMM',
        'MMMMMMMMM::::::MMMMMMMMM',
        '~~~~~~~~~~~==~~~~~~~~sss',
        '~~~~~~~~~~~==~~~~~~~~sss',
        '~~~~~~~~~~~==~~~~~~~~sss',
        'TTTThhhht::::::tTTTTTsss',
        'TTTThhhhTTT::TTTTTSSSsss',
        'TTTThhhh:::::TTTTTSSSsss',
        'TTTTTTTTTTT::TTTTTSSSsss',
        'TTTTTTTTTTT:::::::SSSsss',
        'TTTTTTT,,,,::TTTTTSSSsss',
        'TTTTTTT,w,,::TTTTTSSSsss',
        'TTTTTTT,,,,::TTTTTSSSsss',
        'TTTTwwwwTTT::TTTTTTTTsss',
        'TTTTwwwwwww::TTTTTTTTTTT',
        'TTTTwwwwTTT::TTTTTTTTTTT',
        'TTTTTT,,,,,::TTTTTTTTTTT',
        'TTTTTTTTTTT::TTTTTTTTTTT',
        'TTTTTTTTTTTT:TTTTTTTTTTT'
      ],
      events: [
        { x: 12, y: 29, type: 'south', action: 'south' },
        { x: 12, y: 1, type: 'north', action: 'north' },
        { x: 8, y: 27, type: 'chest', id: 'wild_c1', action: 'chest:wild_c1' },
        { x: 20, y: 22, type: 'chest', id: 'wild_c2', action: 'chest:wild_c2' },
        { x: 15, y: 8, type: 'chest', id: 'wild_c3', action: 'chest:wild_c3' },
        { x: 8, y: 22, type: 'fight', id: 'wild_a', foes: ['rat', 'thorn'], action: 'fight:wild_a:rat,thorn' },
        { x: 14, y: 12, type: 'fight', id: 'wild_b', foes: ['thorn', 'bear'], action: 'fight:wild_b:thorn,bear' },
        { x: 20, y: 18, type: 'pet', action: 'pet' },
        { x: 5, y: 24, type: 'offering', action: 'offering' },
        { x: 5, y: 16, type: 'shrine', action: 'shrine' }
      ]
    },

    f1: {
      id: 'f1', theme: 'f1', w: 20, h: 20, gateFlag: null,
      spawn: { south: { x: 9, y: 18 }, north: { x: 9, y: 1 } },
      rows: [
        '#########.##########',
        '####............####',
        '####..p......p..####',
        '####............####',
        '####..p......p..####',
        '####.....,,.....####',
        '########....########',
        '########....########',
        '######........######',
        '##T,,,.p....p....##',
        '##T,,,............##',
        '##T,,,.p....p....##',
        '##T,,,............##',
        '########....########',
        '########....########',
        '######........######',
        '######........######',
        '######........######',
        '######........######',
        '#########.##########'
      ],
      events: [
        { x: 9, y: 19, type: 'south', action: 'south' },
        { x: 9, y: 0, type: 'north', action: 'north' },
        { x: 12, y: 16, type: 'chest', id: 'f1_c1', action: 'chest:f1_c1' },
        { x: 4, y: 12, type: 'chest', id: 'f1_c2', action: 'chest:f1_c2' },
        { x: 4, y: 10, type: 'fight', id: 'f1_a', foes: ['slime', 'rat'], action: 'fight:f1_a:slime,rat' },
        { x: 16, y: 11, type: 'fight', id: 'f1_b', foes: ['bat', 'slime'], action: 'fight:f1_b:bat,slime' }
      ]
    },

    f2: {
      id: 'f2', theme: 'f2', w: 20, h: 20, gateFlag: 'drain',
      spawn: { south: { x: 9, y: 18 }, north: { x: 9, y: 1 } },
      rows: [
        '#########.##########',
        '#######.....########',
        '#######.....########',
        '########GGG#########',
        '########...#########',
        '###~fffff..fffff~###',
        '###~fffff..fffff~###',
        '###fpffff..ffffpf###',
        '###ffffff..ffffff###',
        '###...fff..fff...###',
        '###..............###',
        '###...fff..fff...###',
        '###ffffff..ffffff###',
        '###fffpff..ffpfff###',
        '###~fffff..fffff~###',
        '###~ffff...fffff~###',
        '#######......#######',
        '#######......#######',
        '#######......#######',
        '#########.##########'
      ],
      events: [
        { x: 9, y: 19, type: 'south', action: 'south' },
        { x: 9, y: 0, type: 'north', action: 'north' },
        { x: 4, y: 10, type: 'drain', action: 'drain' },
        { x: 15, y: 10, type: 'fight', id: 'f2_a', foes: ['crab', 'blue'], action: 'fight:f2_a:crab,blue' },
        { x: 9, y: 8, type: 'fight', id: 'f2_b', foes: ['spirit', 'crab'], action: 'fight:f2_b:spirit,crab' },
        { x: 15, y: 9, type: 'chest', id: 'f2_c1', action: 'chest:f2_c1' },
        { x: 4, y: 6, type: 'chest', id: 'f2_c2', action: 'chest:f2_c2' }
      ]
    },

    f3: {
      id: 'f3', theme: 'f3', w: 20, h: 20, gateFlag: 'warden',
      spawn: { south: { x: 9, y: 18 }, north: { x: 9, y: 1 } },
      rows: [
        '#########.##########',
        '#######.....########',
        '########GGG#########',
        '#######.....########',
        '########...#########',
        '##=====..rr..=====##',
        '##bb===..rr..===tt##',
        '##b====..rr..====t##',
        '##=====p.rr.p=====##',
        '##=====..rr..=====##',
        '##=====..rr..=d===##',
        '##=====..rr..=====##',
        '##=====p.rr.p=====##',
        '##=====..rr..=====##',
        '##=====..rr..=====##',
        '######...rr...######',
        '######...rr...######',
        '######...rr...######',
        '######...rr...######',
        '#########.##########'
      ],
      events: [
        { x: 9, y: 19, type: 'south', action: 'south' },
        { x: 9, y: 0, type: 'north', action: 'north' },
        { x: 9, y: 3, type: 'fight', id: 'warden', foes: ['warden'], action: 'fight:warden:warden', boss: true },
        { x: 14, y: 9, type: 'fight', id: 'f3_a', foes: ['scout', 'sentry'], action: 'fight:f3_a:scout,sentry' },
        { x: 4, y: 13, type: 'fight', id: 'f3_b', foes: ['sentry', 'scout'], action: 'fight:f3_b:sentry,scout' },
        { x: 16, y: 11, type: 'chest', id: 'f3_c1', action: 'chest:f3_c1' },
        { x: 3, y: 11, type: 'chest', id: 'f3_c2', action: 'chest:f3_c2' }
      ]
    },

    f4: {
      id: 'f4', theme: 'f4', w: 20, h: 20, gateFlag: null,
      spawn: { south: { x: 9, y: 18 }, north: { x: 9, y: 1 } },
      rows: [
        '#########.##########',
        '#######......#######',
        '#######......#######',
        '########:::#########',
        '########:::#########',
        '########:::#########',
        '########:::#########',
        '####v...:::....v####',
        '####..p......p..####',
        '#........xx........#',
        '#........xx........#',
        '#..................#',
        '####..p......p..####',
        '####v..........v####',
        '#######......#######',
        '######........######',
        '######........######',
        '######........######',
        '######........######',
        '#########.##########'
      ],
      events: [
        { x: 9, y: 19, type: 'south', action: 'south' },
        { x: 9, y: 0, type: 'north', action: 'north' },
        { x: 2, y: 10, type: 'fountain', action: 'fountain' },
        { x: 12, y: 11, type: 'fight', id: 'f4_a', foes: ['wisp', 'drone'], action: 'fight:f4_a:wisp,drone' },
        { x: 17, y: 10, type: 'fight', id: 'f4_b', foes: ['drone', 'construct'], action: 'fight:f4_b:drone,construct' },
        { x: 11, y: 1, type: 'chest', id: 'f4_c1', action: 'chest:f4_c1' },
        { x: 17, y: 9, type: 'chest', id: 'f4_c2', action: 'chest:f4_c2' }
      ]
    },

    f5: {
      id: 'f5', theme: 'f5', w: 20, h: 20, gateFlag: null,
      spawn: { south: { x: 9, y: 18 }, north: { x: 9, y: 3 } },
      rows: [
        '####################',
        '######........######',
        '######........######',
        '######........######',
        '######........######',
        '#########.##########',
        '##V......::......V##',
        '##...p...::...p...##',
        '##.......::.......##',
        '##..oo...::...oo..##',
        '##..oo...::...oo..##',
        '##.......::.......##',
        '##...p...::...p...##',
        '##.......::.......##',
        '##V......::......V##',
        '######...::...######',
        '######...::...######',
        '######...::...######',
        '######...::...######',
        '#########.##########'
      ],
      events: [
        { x: 9, y: 19, type: 'south', action: 'south' },
        { x: 9, y: 2, type: 'crystal', action: 'crystal' },
        { x: 9, y: 5, type: 'fight', id: 'tidekeeper', foes: ['tidekeeper'], action: 'fight:tidekeeper:tidekeeper', boss: true },
        { x: 4, y: 11, type: 'fight', id: 'f5_a', foes: ['crystal', 'wisp'], action: 'fight:f5_a:crystal,wisp' },
        { x: 15, y: 8, type: 'fight', id: 'f5_b', foes: ['crystal', 'drone'], action: 'fight:f5_b:crystal,drone' },
        { x: 3, y: 8, type: 'chest', id: 'f5_c1', action: 'chest:f5_c1' },
        { x: 16, y: 12, type: 'chest', id: 'f5_c2', action: 'chest:f5_c2' }
      ]
    }
  };

  /* Build lookup tables */
  var MAPS = {};
  (function initMaps() {
    for (var id in MAP_DEFS) {
      if (!Object.prototype.hasOwnProperty.call(MAP_DEFS, id)) continue;
      var def = MAP_DEFS[id];
      def.w = def.rows[0].length;
      def.h = def.rows.length;
      def.evAt = {};
      for (var i = 0; i < def.events.length; i++) {
        var ev = def.events[i];
        def.evAt[ev.x + ',' + ev.y] = ev;
      }
      def._cache = {};
      MAPS[id] = def;
    }
  })();

  /* ------------------------------------------------------------------ *
   *  State logic
   * ------------------------------------------------------------------ */
  function chestOpen(g, id) { return flag(g, id); }
  function fightDone(g, id) { return flag(g, id); }
  function drainDone(g) { return flag(g, 'drain'); }
  function gateOpen(map, g) {
    if (!map.gateFlag) return true;
    return flag(g, map.gateFlag);
  }
  function crystalDone(g) {
    var f = flagsOf(g);
    if (f.crystal || f.crystalLit || f.crystalRestored || f.crystalUsed || f.crystalDone || f.crystal_restored || f.restored) return true;
    return g && (g.stage === 'return' || g.stage === 'done');
  }
  function tidekeeperDone(g) { return flag(g, 'tidekeeper'); }
  function petDone(g) { var f = flagsOf(g); return !!(f.pet || f.petFound || f.petRescued || f.petReturned); }
  function offeringDone(g) { var f = flagsOf(g); return !!(f.offering || f.hasOffering || f.offeringTaken); }
  function shrineDone(g) { var f = flagsOf(g); return !!(f.shrine || f.shrineDone || f.offeringGiven || f.offeringDelivered); }

  /* Base semantic of a grid character, honouring flood/gate state. */
  function baseKind(map, ch, g) {
    switch (ch) {
      case '.': case ',': case 'S': case 'h': return 'floor';
      case ':': case '=': case 'r': return 'road';
      case 'w': return 'woods';
      case 'f': return drainDone(g) ? 'floor' : 'wall';
      case 'G': return gateOpen(map, g) ? 'floor' : 'wall';
      default: return 'wall';
    }
  }

  var FLOORABLE = { chest: 1, fight: 1, drain: 1, pet: 1, offering: 1 };

  /* Resolve one event tile: returns an action string, or a base kind
     ('floor' | 'wall') when the event is not currently interactable. */
  function resolveEvent(map, ev, g, base) {
    switch (ev.type) {
      case 'south':
        return 'south';
      case 'north':
        return gateOpen(map, g) ? 'north' : 'wall';
      case 'chest':
        if (chestOpen(g, ev.id)) return 'floor';
        return base === 'wall' ? 'wall' : ev.action;
      case 'fight':
        if (fightDone(g, ev.id)) return 'floor';
        return base === 'wall' ? 'wall' : ev.action;
      case 'drain':
        if (base === 'wall') return 'wall';
        return drainDone(g) ? 'floor' : 'drain';
      case 'fountain':
        if (base === 'wall') return 'wall';
        return 'fountain';
      case 'crystal':
        if (crystalDone(g)) return 'wall';
        if (!tidekeeperDone(g)) return 'wall';
        return 'crystal';
      case 'pet':
        if (base === 'wall') return 'wall';
        return petDone(g) ? 'floor' : 'pet';
      case 'offering':
        if (base === 'wall') return 'wall';
        return offeringDone(g) ? 'floor' : 'offering';
      case 'shrine':
        return shrineDone(g) ? 'wall' : 'shrine';
      default:
        return 'wall';
    }
  }

  function tileAt(g, x, y) {
    if (!g) return 'wall';
    var map = MAPS[g.map];
    if (!map) return 'wall';
    var tx = Math.floor(Number(x)), ty = Math.floor(Number(y));
    if (!isFinite(tx) || !isFinite(ty) || tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return 'wall';
    var row = map.rows[ty];
    var ch = row.charAt(tx);
    var base = baseKind(map, ch, g);
    var ev = map.evAt[tx + ',' + ty];
    if (!ev) return base;
    var res = resolveEvent(map, ev, g, base);
    if (res === 'wall' || res === 'floor') return res;
    /* Action tiles are always blocked; the action string is returned
       instead of a terrain kind. */
    return res;
  }

  function eventsList(g) {
    var out = [];
    if (!g) return out;
    var map = MAPS[g.map];
    if (!map) return out;
    for (var i = 0; i < map.events.length; i++) {
      var ev = map.events[i];
      var tx = ev.x, ty = ev.y;
      var base = baseKind(map, map.rows[ty].charAt(tx), g);
      var res = resolveEvent(map, ev, g, base);
      if (res !== 'wall' && res !== 'floor') out.push({ x: tx, y: ty, action: res });
    }
    return out;
  }

  function spawnPoint(mapId, side) {
    var map = MAPS[mapId];
    if (!map) return { x: 0, y: 0 };
    var key = side === 'north' ? 'north' : 'south';
    var p = map.spawn[key];
    return { x: p.x, y: p.y };
  }

  /* ------------------------------------------------------------------ *
   *  Sprite cache + pre-rendered prop art
   * ------------------------------------------------------------------ */
  var spriteCache = {};

  function makeSprite(key, w, h, ox, oy, painter, param) {
    if (Object.prototype.hasOwnProperty.call(spriteCache, key)) return spriteCache[key];
    var cv = null;
    if (canCanvas()) {
      try {
        var cv1 = document.createElement('canvas');
        cv1.width = w; cv1.height = h;
        var x1 = cv1.getContext('2d');
        if (x1) {
          x1.save(); x1.translate(ox, oy);
          painter(x1, param);
          x1.restore();
          cv = cv1;
        }
      } catch (err) { cv = null; }
    }
    spriteCache[key] = cv;
    return cv;
  }

  function blitSprite(ctx, key, w, h, ox, oy, painter, param, ax, ay) {
    var spr = makeSprite(key, w, h, ox, oy, painter, param);
    ax = Math.round(ax); ay = Math.round(ay);
    if (spr) {
      if (ctx && typeof ctx.drawImage === 'function') ctx.drawImage(spr, ax - ox, ay - oy);
      return;
    }
    if (!ctx || typeof ctx.save !== 'function' || typeof ctx.translate !== 'function') {
      painter(ctx, param);
      return;
    }
    ctx.save();
    ctx.translate(ax, ay);
    painter(ctx, param);
    ctx.restore();
  }

  function paintTree(c, p) {
    var v = p.v || 0, f1 = !!p.f1;
    var pal = f1
      ? (v === 2
        ? { o: '#0f2224', d: '#193f3a', m: '#245a4c', l: '#3a7c60', h: '#6bb486', hi: '#a0dca8' }
        : { o: '#122826', d: '#1f4c40', m: '#2b6b54', l: '#438f66', h: '#78c98a', hi: '#b2e8ad' })
      : (v === 2
        ? { o: '#123024', d: '#1a4c34', m: '#266b42', l: '#358a4e', h: '#64bd66', hi: '#98dc80' }
        : { o: '#163a2b', d: '#1f5a3a', m: '#2e7d4a', l: '#3f9c56', h: '#78cf6e', hi: '#a4e27f' });
    /* trunk and roots */
    P(c, -2, -8, 4, 9, '#3a2a22'); P(c, -2, -8, 1, 8, '#6b4a32');
    P(c, 1, -7, 1, 7, '#241812'); P(c, -3, -1, 6, 2, '#2f211c');
    P(c, -4, 0, 3, 1, '#3a2a22'); P(c, 1, 0, 3, 1, '#3a2a22');
    var sway = (v % 2) ? 1 : 0;
    /* canopy mass */
    D(c, -4, -14, 6, pal.o); D(c, 4, -15, 6, pal.o); D(c, 0, -20, 7, pal.o); D(c, 0, -11, 6, pal.o);
    D(c, -4, -15, 5, pal.d); D(c, 4, -16, 5, pal.d); D(c, sway, -21, 6, pal.m); D(c, 0, -12, 5, pal.d);
    D(c, -3 + sway, -19, 4, pal.m); D(c, 3, -17, 4, pal.m); D(c, -4, -13, 3, pal.m);
    D(c, -3 + sway, -21, 3, pal.l); D(c, 2, -19, 3, pal.l); D(c, -5, -15, 2, pal.l); D(c, 3, -13, 2, pal.l);
    P(c, -3, -24, 3, 2, pal.h); P(c, 1, -22, 2, 2, pal.h); P(c, -6, -17, 2, 1, pal.h); P(c, 4, -16, 2, 1, pal.h);
    P(c, -2, -25, 2, 1, pal.hi); P(c, 2, -21, 1, 1, pal.hi);
    P(c, -5, -8, 3, 1, pal.d); P(c, 3, -8, 3, 1, pal.d); P(c, -1, -7, 2, 1, pal.d);
    if (v % 3 === 0) P(c, 1, -24, 1, 1, pal.hi);
    if (v % 3 === 1) P(c, -6, -12, 1, 1, pal.h);
    if (f1 && v % 2 === 0) { P(c, -2, -18, 1, 2, '#3e7a44'); P(c, 2, -14, 1, 1, '#9ad67a'); }
  }

  function paintBush(c, p) {
    var v = p.v || 0, f1 = !!p.f1;
    var o = f1 ? '#16342c' : '#1b4a30', d = f1 ? '#256048' : '#276b3e';
    var m = f1 ? '#3a8a60' : '#3a9050', l = f1 ? '#63b97c' : '#63c46a', h = f1 ? '#a4e2a0' : '#a4e27f';
    D(c, -3, -5, 5, o); D(c, 3, -5, 5, o); D(c, 0, -8, 5, o);
    D(c, -3, -5, 4, d); D(c, 3, -5, 4, d); D(c, 0, -8, 4, m);
    D(c, -2, -7, 2, l); D(c, 2, -6, 2, m);
    P(c, -4, -5, 2, 1, l); P(c, 1, -9, 2, 1, h); P(c, -1, -10, 2, 1, h);
    P(c, -1, -1, 2, 3, '#3a2a22'); P(c, -1, -1, 1, 3, '#6b4a32');
    if (v % 3 === 0) { P(c, 3, -8, 1, 1, '#ffe36e'); P(c, 4, -7, 1, 1, '#ffd24a'); }
    if (v % 3 === 1) { P(c, -3, -4, 1, 1, '#ff9ab4'); P(c, -2, -5, 1, 1, '#ffd0dc'); }
    if (f1 && v % 2 === 0) { P(c, 0, -11, 1, 2, '#65b266'); P(c, 2, -3, 1, 1, '#78cf6e'); }
  }

  function paintBoulder(c, p) {
    var v = p.v || 0;
    P(c, -5, -2, 10, 3, '#2a3348');
    D(c, 0, -5, 5, '#39445c');
    D(c, -2, -5, 4, '#5c6b82'); D(c, 2, -4, 4, '#4a5870');
    P(c, -4, -6, 3, 2, '#8a99ae'); P(c, -3, -8, 2, 1, '#c0cbdb'); P(c, 2, -3, 2, 1, '#6f7f96');
    P(c, -5, -1, 2, 1, '#4f9a5c');
    if (v % 2) P(c, 3, -6, 1, 1, '#78c06a');
  }

  /* fluted column used by ruins (f1), flooded halls (f2), barracks (f3), sanctuary (f5) */
  function paintColumn(c, p) {
    var pal = p.pal, v = p.v || 0;
    var o = pal.o, d = pal.d, m = pal.m, l = pal.l, h = pal.h;
    /* plinth */
    P(c, -7, -4, 14, 4, o);
    P(c, -6, -4, 12, 3, d);
    P(c, -6, -3, 12, 1, m); P(c, 3, -2, 3, 2, o);
    /* shaft */
    P(c, -5, -22, 10, 19, o);
    P(c, -4, -22, 8, 18, m);
    P(c, -4, -22, 2, 18, l); P(c, 2, -21, 2, 17, d);
    P(c, -3, -20, 1, 14, h);
    P(c, -1, -21, 1, 16, d); P(c, 1, -20, 1, 12, d);
    /* capital / broken top */
    P(c, -6, -25, 12, 3, o); P(c, -5, -25, 10, 2, l); P(c, -5, -24, 10, 1, m);
    P(c, -3, -27, 6, 2, m); P(c, -2, -28, 3, 1, h);
    if (v % 2 === 0) { P(c, -6, -25, 2, 1, d); P(c, 4, -26, 2, 2, o); }
    /* wear */
    P(c, -5, -10, 2, 2, d); P(c, 1, -17, 1, 2, o);
    if (pal.moss) { P(c, -5, -8, 1, 5, pal.moss); P(c, -4, -6, 2, 1, pal.moss); P(c, 2, -23, 2, 1, pal.moss); }
    if (pal.rune) { P(c, 0, -16, 1, 3, pal.rune); P(c, -2, -13, 4, 1, pal.rune); P(c, 0, -12, 1, 1, pal.rune); }
    if (pal.gold) { P(c, -5, -25, 10, 1, pal.gold); P(c, -6, -4, 12, 1, pal.gold); }
  }

  function paintBunk(c, p) {
    var v = p.v || 0;
    var o = '#2a1a12', d = '#5a3822', m = '#8a5a34', l = '#b9824c';
    /* head posts */
    P(c, -8, -24, 2, 24, o); P(c, -8, -24, 1, 22, l);
    P(c, 6, -20, 2, 20, o); P(c, 6, -20, 1, 18, m);
    /* top bunk */
    P(c, -8, -18, 16, 8, o);
    P(c, -7, -17, 14, 2, '#efe6cc'); P(c, -6, -17, 4, 2, '#ffffff');
    P(c, -7, -15, 14, 4, v % 2 ? '#a12b34' : '#8a2a3a');
    P(c, -7, -15, 14, 1, v % 2 ? '#d8504a' : '#b8404a');
    P(c, -7, -12, 14, 1, d); P(c, -7, -11, 14, 1, o);
    /* bottom bunk */
    P(c, -8, -9, 16, 8, o);
    P(c, -7, -8, 14, 2, '#e6dcc0'); P(c, -6, -8, 4, 2, '#f8f4e6');
    P(c, -7, -6, 14, 4, v % 2 ? '#7a2a34' : '#6f3f2a');
    P(c, -7, -6, 14, 1, v % 2 ? '#a84a4a' : '#9a6a3a');
    P(c, -7, -3, 14, 1, d);
    /* ladder */
    P(c, -1, -18, 1, 15, l); P(c, 2, -18, 1, 15, m);
    P(c, -1, -14, 4, 1, l); P(c, -1, -9, 4, 1, l);
  }

  function paintRack(c, p) {
    var v = p.v || 0;
    var o = '#2a1a12', d = '#5a3822', m = '#8a5a34', l = '#c08a50';
    P(c, -9, -20, 2, 20, o); P(c, -9, -20, 1, 18, m);
    P(c, 7, -20, 2, 20, o); P(c, 7, -20, 1, 18, l);
    P(c, -9, -13, 18, 2, o); P(c, -9, -13, 18, 1, l);
    P(c, -9, -4, 18, 2, o); P(c, -9, -4, 18, 1, m);
    /* spears */
    P(c, -6, -28, 1, 24, d); P(c, -6, -30, 1, 3, '#cfd8e6'); P(c, -7, -29, 3, 1, '#eef4fb'); P(c, -5, -28, 1, 1, '#8a99ae');
    P(c, 0, -26, 1, 22, d); P(c, 0, -29, 1, 4, '#cfd8e6'); P(c, -1, -27, 3, 1, '#eef4fb');
    /* swords */
    if (v % 2) {
      P(c, -3, -25, 1, 12, '#dfe8f4'); P(c, -4, -25, 3, 1, '#ffffff'); P(c, -4, -13, 3, 1, '#c89a3a');
      P(c, 3, -23, 1, 10, '#c6d2e2'); P(c, 2, -13, 3, 1, '#c89a3a');
    } else {
      P(c, 3, -25, 1, 12, '#dfe8f4'); P(c, 4, -24, 1, 10, '#9fb0c8'); P(c, 2, -13, 3, 1, '#c89a3a');
      P(c, -3, -23, 1, 10, '#c6d2e2'); P(c, -4, -13, 3, 1, '#c89a3a');
    }
    /* round shield on the rack */
    D(c, 5, -8, 5, o); D(c, 5, -8, 4, '#7a2a34'); D(c, 5, -8, 2, '#b98246'); P(c, 5, -8, 1, 1, '#ffe0a0');
  }

  function paintDummy(c, p) {
    var v = p.v || 0;
    /* post + crossbar */
    P(c, -1, -26, 2, 26, '#3a2418'); P(c, -1, -26, 1, 24, '#7a5232');
    P(c, -8, -19, 16, 2, '#3a2418'); P(c, -8, -19, 16, 1, '#8a5a34');
    /* straw head */
    P(c, -4, -29, 8, 6, '#3a2a12'); P(c, -3, -29, 6, 5, '#d8b45a'); P(c, -2, -29, 3, 2, '#f4dc8a');
    P(c, -3, -26, 6, 1, '#a8803a'); P(c, -2, -27, 1, 1, '#4a3218'); P(c, 1, -27, 1, 1, '#4a3218');
    /* straw body */
    P(c, -5, -17, 10, 11, '#3a2a12'); P(c, -4, -17, 8, 10, '#d8b45a');
    P(c, -4, -17, 2, 8, '#f4dc8a'); P(c, 2, -16, 2, 8, '#b08a3a');
    P(c, -4, -12, 8, 1, '#8a6a2a'); P(c, -4, -9, 8, 1, '#8a6a2a'); P(c, -5, -15, 10, 1, '#a8803a');
    /* shield target */
    D(c, 3, -11, 5, '#2a1a12'); D(c, 3, -11, 4, '#8a3a34'); D(c, 3, -11, 2, '#d8b45a'); D(c, 3, -11, 1, '#c7464a');
    /* loose straw */
    P(c, -6, -7, 2, 1, '#d8b45a'); P(c, 5, -6, 2, 1, '#d8b45a');
    if (v % 2) P(c, -5, -18, 1, 2, '#f4dc8a');
  }

  function paintCoil(c, p) {
    var v = p.v || 0;
    P(c, -6, -4, 12, 4, '#16182e'); P(c, -5, -4, 10, 3, '#3b3f66'); P(c, -5, -4, 10, 1, '#7a80b4');
    P(c, -5, -7, 10, 3, '#272a4a'); P(c, -4, -7, 8, 1, '#5a5f92');
    /* copper column */
    P(c, -2, -24, 4, 18, '#5a2e1c'); P(c, -2, -24, 1, 17, '#d88a3a'); P(c, 1, -23, 1, 16, '#8a4a24');
    for (var i = 0; i < 4; i++) {
      var yy = -22 + i * 4;
      P(c, -5, yy, 10, 2, '#3a1c10'); P(c, -4, yy, 8, 1, '#f0b45a'); P(c, 2, yy + 1, 2, 1, '#8a4a24');
    }
    /* orb */
    D(c, 0, -28, 5, '#1c2a4a'); D(c, 0, -28, 4, '#2f7a9a'); D(c, 0, -28, 3, '#4fd6e6');
    P(c, -2, -30, 2, 2, '#d8fbff'); P(c, 0, -31, 1, 1, '#ffffff');
    if (v % 2) { P(c, 4, -31, 1, 2, '#b38cff'); P(c, 5, -30, 1, 1, '#e6d8ff'); }
  }

  function paintVat(c, p) {
    var v = p.v || 0;
    /* frame */
    P(c, -10, -6, 20, 6, '#14152c'); P(c, -9, -6, 18, 4, '#34365e'); P(c, -9, -6, 18, 1, '#7d82b8');
    P(c, -7, -4, 14, 2, '#5a5f92');
    /* glass tank */
    P(c, -8, -28, 16, 23, '#0e1024');
    P(c, -7, -27, 14, 21, '#1a3a56');
    P(c, -7, -27, 14, 2, '#2a5a7a');
    /* liquid */
    P(c, -6, -22, 12, 15, v % 2 ? '#1f8a9a' : '#2f9a5a');
    P(c, -6, -22, 12, 2, v % 2 ? '#5fe0e6' : '#7fe08a');
    P(c, -5, -21, 2, 11, v % 2 ? '#8ff0f4' : '#b8f4a8');
    P(c, 3, -20, 2, 10, v % 2 ? '#166878' : '#1f7444');
    /* bubbles static */
    P(c, -2, -18, 2, 2, v % 2 ? '#b8fbff' : '#d8ffc0'); P(c, 2, -14, 1, 1, '#ffffff'); P(c, -3, -11, 1, 1, '#9ff0f4');
    /* glass shine */
    P(c, -7, -26, 1, 18, '#6fa8c8'); P(c, 5, -25, 1, 12, '#3f7898');
    /* caps and pipes */
    P(c, -9, -30, 18, 3, '#2a2c52'); P(c, -9, -30, 18, 1, '#8a90c8');
    P(c, -9, -28, 3, 2, '#b98246'); P(c, 6, -28, 3, 2, '#b98246');
    P(c, -3, -34, 6, 4, '#3a3d6a'); P(c, -3, -34, 6, 1, '#9aa0d8'); P(c, -1, -32, 2, 1, '#4fd6e6');
    P(c, 7, -22, 3, 2, '#c89a4a'); P(c, 7, -22, 1, 6, '#8a6a2a');
  }

  function paintReactor(c, p) {
    var v = p.v || 0;
    /* base machinery 2x2 tiles */
    P(c, -16, -8, 32, 8, '#111228'); P(c, -15, -8, 30, 6, '#3a3d68');
    P(c, -15, -8, 30, 1, '#8a90c8'); P(c, -13, -5, 26, 2, '#23254a');
    P(c, -12, -12, 24, 5, '#1a1b38'); P(c, -12, -12, 24, 1, '#5a5f96'); P(c, -12, -11, 24, 1, '#2c2f58');
    /* side tanks */
    P(c, -16, -24, 6, 14, '#151632'); P(c, -15, -23, 4, 11, '#2a7a9a'); P(c, -15, -23, 1, 10, '#8ff0f4'); P(c, 10, -24, 6, 14, '#151632'); P(c, 11, -23, 4, 11, '#7a2f9a'); P(c, 12, -23, 1, 10, '#e0a0ff');
    /* central column */
    P(c, -10, -30, 20, 20, '#10112a');
    P(c, -9, -29, 18, 18, '#24264a'); P(c, -9, -29, 18, 1, '#6a70a8');
    P(c, -7, -27, 4, 14, '#3a3d6a'); P(c, 3, -27, 4, 14, '#1a1c38');
    /* arcane core */
    D(c, 0, -20, 9, '#0c0d24'); D(c, 0, -20, 8, '#3a1f6a'); D(c, 0, -20, 6, '#7a3fc0');
    D(c, 0, -20, 4, '#c85cd6'); D(c, 0, -20, 2, '#ffd0ff'); P(c, -1, -22, 2, 2, '#ffffff');
    /* rings */
    P(c, -9, -25, 18, 2, '#c89a4a'); P(c, -9, -17, 18, 2, '#c89a4a'); P(c, -9, -25, 18, 1, '#ffe0a0');
    P(c, -3, -31, 6, 2, '#3a3d6a'); P(c, -3, -31, 6, 1, '#9aa0d8');
    P(c, -2, -36, 4, 5, '#2a2c52'); P(c, -1, -38, 2, 3, '#4fd6e6'); P(c, 0, -39, 1, 1, '#ffffff');
    /* pipes */
    P(c, -13, -13, 3, 6, '#b98246'); P(c, 10, -13, 3, 6, '#b98246');
  }

  function crystalShape(c, cx, topY, hgt, halfW, pal) {
    for (var i = 0; i < hgt; i++) {
      var f = (i + 0.5) / hgt;
      var hw = Math.max(1, Math.round(halfW * Math.sin(Math.PI * f)));
      P(c, cx - hw, topY + i, hw * 2 + 1, 1, pal.o);
      for (var dx = -hw + 1; dx <= hw - 1; dx++) {
        var col = dx < -hw * 0.3 ? pal.l : (dx > hw * 0.25 ? pal.d : pal.m);
        if (dx === -Math.max(1, Math.floor(hw * 0.45)) && i > hgt * 0.18 && i < hgt * 0.6) col = pal.h;
        if (dx === hw - 1 && i > hgt * 0.35 && i < hgt * 0.7) col = pal.o;
        P(c, cx + dx, topY + i, 1, 1, col);
      }
    }
  }

  function paintCrystalCluster(c, p) {
    var v = p.v || 0;
    var ice = { o: '#0a2a4a', d: '#1a6a9a', m: '#2fa6c8', l: '#6fe0ee', h: '#e0ffff' };
    var vio = { o: '#1c1446', d: '#4a309a', m: '#7a5cd8', l: '#b49cf4', h: '#f0e8ff' };
    var rose = { o: '#3a1446', d: '#8a3a9a', m: '#c85cd6', l: '#f0a0f4', h: '#fff0ff' };
    /* base rocks */
    D(c, 0, -3, 9, '#11162e'); D(c, -2, -4, 7, '#232b50'); P(c, -6, -4, 4, 2, '#3f4b7a');
    crystalShape(c, -5, -18, 16, 4, vio);
    crystalShape(c, 5, -21, 19, 4, ice);
    crystalShape(c, 0, -30, 27, 6, v % 2 ? ice : rose);
    crystalShape(c, -2, -24, 20, 3, rose);
    /* sparkle */
    P(c, -2, -26, 1, 2, '#ffffff'); P(c, 3, -27, 1, 1, '#ffffff');
    if (v % 3 === 0) P(c, -5, -15, 1, 1, '#ffffff');
    if (v % 3 === 1) P(c, 6, -18, 1, 1, '#e0ffff');
  }

  function paintSanctuaryColumn(c, p) {
    paintColumn(c, p, null);
  }

  /* ------------------------------------------------------------------ *
   *  Tile painters (base terrain layer)
   * ------------------------------------------------------------------ */
  function isRoadCh(ch) { return ch === ':' || ch === '=' || ch === 'r'; }
  function isWaterCh(ch) { return ch === '~' || ch === 's' || ch === 'o'; }
  function baseWallCh(ch) { return ch !== '' && '#MXTtRpVvxbd'.indexOf(ch) >= 0; }
  function waterN(ch) { return ch === '~' || ch === 's'; }

  function floorShadow(c, X, Y, U, Lf, Rt, cols, bottom) {
    if (baseWallCh(U)) {
      P(c, X, Y, 16, 1, cols[0]); P(c, X, Y + 1, 16, 1, cols[1]);
      if (cols[2]) P(c, X, Y + 2, 16, 1, cols[2]);
    }
    if (baseWallCh(Lf)) { P(c, X, Y, 1, 16, cols[1]); if (cols[2] && !baseWallCh(U)) P(c, X + 1, Y, 1, 16, cols[2]); }
    if (baseWallCh(Rt)) { P(c, X + 15, Y, 1, 16, cols[1]); if (cols[2] && !baseWallCh(U)) P(c, X + 14, Y, 1, 16, cols[2]); }
    if (bottom && baseWallCh(bottom)) { P(c, X, Y + 15, 16, 1, cols[0]); }
  }

  /* ---------------- WILD ---------------- */
  function paintWildTile(c, map, tx, ty, ch, X, Y, g, U, Dn, Lf, Rt) {
    var hv = hash(tx, ty, 101);
    var i, bx, by;
    if (ch === ',') {
      var gb = ['#3f9c56', '#399252', '#43a25a', '#3a9654'];
      P(c, X, Y, 16, 16, gb[Math.floor(hash(tx, ty, 11) * 4)]);
      for (i = 0; i < 4; i++) P(c, X + Math.floor(hash(tx + i, ty, 12) * 15), Y + Math.floor(hash(tx, ty + i, 13) * 15), 2, 1, '#348a50');
      for (i = 0; i < 7; i++) {
        bx = X + Math.floor(hash(tx, ty, 20 + i) * 15); by = Y + 1 + Math.floor(hash(tx, ty, 40 + i) * 13);
        if (i % 3 === 0) { P(c, bx, by + 1, 1, 2, '#287a49'); P(c, bx + 1, by, 1, 1, '#63c46a'); }
        else if (i % 3 === 1) { P(c, bx, by, 1, 2, '#74cd6c'); P(c, bx + 1, by + 1, 1, 1, '#8fdc78'); }
        else P(c, bx, by, 1, 1, '#2c804c');
      }
      var fl = hash(tx, ty, 57);
      if (fl > 0.84) { P(c, X + 4 + Math.floor(hv * 6), Y + 5, 1, 1, '#ffe36e'); P(c, X + 5 + Math.floor(hv * 6), Y + 4, 1, 1, '#fff7c4'); P(c, X + 5 + Math.floor(hv * 6), Y + 5, 1, 1, '#ffd24a'); }
      if (fl < 0.1) { P(c, X + 10, Y + 11, 1, 1, '#ffb1c8'); P(c, X + 9, Y + 12, 1, 1, '#ff8fb0'); P(c, X + 11, Y + 12, 1, 1, '#fff0d0'); }
      if (fl > 0.44 && fl < 0.5) { P(c, X + 3, Y + 12, 1, 1, '#c4a6ff'); P(c, X + 4, Y + 11, 1, 1, '#e3d2ff'); }
      if (waterN(U)) P(c, X, Y, 16, 2, '#2e6b45');
      if (waterN(Dn)) P(c, X, Y + 13, 16, 3, '#2a5f3f');
      if (waterN(Lf)) P(c, X, Y, 2, 16, '#2e6b45');
      if (waterN(Rt)) P(c, X + 13, Y, 3, 16, '#2a5f3f');
      return;
    }
    if (ch === 'w') {
      /* mossy forest trail */
      var wb = ['#3d6e46', '#376640', '#42734a'];
      P(c, X, Y, 16, 16, wb[Math.floor(hv * 3)]);
      P(c, X + 2, Y + 11, 7, 2, '#335e3c'); P(c, X + 9, Y + 3, 5, 2, '#335e3c');
      P(c, X + 4, Y + 5, 6, 3, '#4b8252'); P(c, X + 10, Y + 9, 4, 3, '#4b8252');
      P(c, X + 3, Y + 6, 2, 1, '#68a566'); P(c, X + 11, Y + 2, 1, 1, '#68a566');
      P(c, X + 8, Y + 12, 2, 1, '#9c8a4e'); P(c, X + 2, Y + 2, 2, 1, '#8a7a42');
      P(c, X + 12, Y + 6, 1, 2, '#6d5a36'); P(c, X + 6, Y + 9, 1, 1, '#244c34');
      if (hash(tx, ty, 77) > 0.7) { P(c, X + 5, Y + 13, 1, 1, '#8fdc78'); P(c, X + 6, Y + 12, 1, 1, '#63c46a'); }
      if (baseWallCh(U)) { P(c, X, Y, 16, 2, '#2a5238'); }
      if (baseWallCh(Lf)) P(c, X, Y, 2, 16, '#2a5238');
      if (baseWallCh(Rt)) P(c, X + 14, Y, 2, 16, '#2a5238');
      return;
    }
    if (ch === ':') {
      var rb = ['#c9a36a', '#c59d63', '#cfa972'];
      P(c, X, Y, 16, 16, rb[Math.floor(hv * 3)]);
      var upOk = isRoadCh(U) || U === 'S' || U === '=' || U === '';
      var dnOk = isRoadCh(Dn) || Dn === 'S' || Dn === '=';
      var lfOk = isRoadCh(Lf) || Lf === 'S' || Lf === '=';
      var rtOk = isRoadCh(Rt) || Rt === 'S' || Rt === '=';
      if (!upOk) { P(c, X, Y, 16, 2, '#9b7447'); P(c, X, Y + 2, 16, 1, '#e0bf88'); }
      if (!dnOk) { P(c, X, Y + 14, 16, 2, '#8a6540'); }
      if (!lfOk) { P(c, X, Y, 2, 16, '#9b7447'); if (upOk) P(c, X + 2, Y, 1, 16, '#e0bf88'); }
      if (!rtOk) { P(c, X + 14, Y, 2, 16, '#8a6540'); }
      for (i = 0; i < 5; i++) {
        bx = X + 2 + Math.floor(hash(tx, ty, 110 + i) * 12); by = Y + 2 + Math.floor(hash(tx, ty, 130 + i) * 12);
        P(c, bx, by, 2, 1, '#ecd4a4'); P(c, bx, by + 1, 2, 1, '#a9834f');
      }
      if (Math.abs(tx) % 3 !== 0) { P(c, X + 4, Y + 4, 1, 2, '#b58c58'); P(c, X + 11, Y + 9, 1, 2, '#b58c58'); }
      P(c, X + 7, Y + 6, 1, 1, '#8a6540'); P(c, X + 12, Y + 2, 1, 1, '#f4e0b6');
      return;
    }
    if (ch === 'S') {
      var sb = ['#e6c387', '#e2bd80', '#e8c88e'];
      P(c, X, Y, 16, 16, sb[Math.floor(hv * 3)]);
      for (i = 0; i < 3; i++) {
        bx = X + Math.floor(hash(tx, ty, 150 + i) * 10); by = Y + 2 + Math.floor(hash(tx, ty, 160 + i) * 11);
        P(c, bx, by, 4, 1, '#d2aa70'); P(c, bx + 1, by + 1, 2, 1, '#f7e2b0');
      }
      if (hv > 0.8) { P(c, X + 10, Y + 10, 2, 1, '#fff0c4'); P(c, X + 11, Y + 9, 1, 2, '#fff0c4'); P(c, X + 11, Y + 10, 1, 1, '#c59a63'); }
      if (hv < 0.15) { P(c, X + 4, Y + 5, 2, 1, '#ffb1c8'); P(c, X + 5, Y + 4, 1, 1, '#fff0d0'); }
      if (waterN(U)) P(c, X, Y, 16, 2, '#c59a63');
      if (waterN(Dn)) { P(c, X, Y + 12, 16, 4, '#c59a63'); P(c, X, Y + 12, 16, 1, '#a67c4e'); }
      if (waterN(Lf)) P(c, X, Y, 2, 16, '#c59a63');
      if (waterN(Rt)) { P(c, X + 12, Y, 4, 16, '#c59a63'); P(c, X + 12, Y, 1, 16, '#a67c4e'); }
      return;
    }
    if (ch === '~') {
      var wb2 = ['#2b7fa8', '#2a79a2', '#2e86b0'];
      P(c, X, Y, 16, 16, wb2[Math.floor(hv * 3)]);
      P(c, X + 1, Y + 3, 9, 2, '#1f6389'); P(c, X + 6, Y + 10, 8, 2, '#1f6389');
      P(c, X + 3, Y + 13, 6, 1, '#3d94b8'); P(c, X + 10, Y + 6, 4, 1, '#3d94b8');
      if (!waterN(U) && U !== '') { P(c, X, Y, 16, 2, '#1b4d70'); P(c, X, Y + 2, 16, 1, '#3d94b8'); }
      if (!waterN(Dn) && Dn !== '') { P(c, X, Y + 14, 16, 2, '#1b4d70'); }
      if (!waterN(Lf) && Lf !== '') { P(c, X, Y, 2, 16, '#1b4d70'); P(c, X + 2, Y, 1, 16, '#3d94b8'); }
      if (!waterN(Rt) && Rt !== '') { P(c, X + 14, Y, 2, 16, '#1b4d70'); }
      return;
    }
    if (ch === 's') {
      var sb2 = ['#1f6296', '#1e5d90', '#22689e'];
      P(c, X, Y, 16, 16, sb2[Math.floor(hv * 3)]);
      P(c, X + 2, Y + 4, 10, 2, '#164a79'); P(c, X + 7, Y + 12, 7, 2, '#164a79');
      P(c, X + 11, Y + 7, 3, 1, '#2f7db0'); P(c, X + 3, Y + 9, 3, 1, '#2f7db0');
      if (Dn === 'S' || Lf === 'S' || Rt === 'S' || U === 'S') {
        if (Dn === 'S') { P(c, X, Y + 12, 16, 4, '#3fa0c4'); P(c, X, Y + 12, 16, 1, '#8fd8ec'); }
        if (U === 'S') { P(c, X, Y, 16, 3, '#3288b0'); }
        if (Lf === 'S') { P(c, X, Y, 3, 16, '#3288b0'); }
        if (Rt === 'S') { P(c, X + 13, Y, 3, 16, '#3288b0'); }
      }
      return;
    }
    if (ch === '=') {
      /* Old Stone Bridge */
      P(c, X, Y, 16, 16, '#8e97aa');
      P(c, X, Y, 16, 1, '#aeb7c8'); P(c, X, Y + 15, 16, 1, '#4b546a');
      P(c, X + 7, Y, 1, 16, '#4b546a'); P(c, X, Y + 7, 16, 1, '#5d667d');
      P(c, X + 1, Y + 1, 5, 1, '#c3cbd9'); P(c, X + 8, Y + 8, 6, 1, '#b6bfd0');
      P(c, X + 2, Y + 9, 3, 1, '#6b748c'); P(c, X + 10, Y + 2, 3, 1, '#6b748c');
      if (hv > 0.6) { P(c, X + 12, Y + 13, 3, 1, '#4f8a5a'); P(c, X + 3, Y + 5, 2, 1, '#5d9a68'); }
      if (hv < 0.25) P(c, X + 9, Y + 12, 4, 1, '#77819a');
      /* stone rails on sides facing open water */
      var railL = !isRoadCh(Lf) && (waterN(Lf) || Lf === '' || Lf === 'T' || Lf === 'M');
      var railR = !isRoadCh(Rt) && (waterN(Rt) || Rt === '' || Rt === 'T' || Rt === 'M');
      if (railL) {
        P(c, X, Y, 3, 16, '#4b546a'); P(c, X, Y, 2, 16, '#b6c0d2'); P(c, X, Y, 1, 16, '#e0e6f0');
        if (ty % 2 === 0) { P(c, X, Y, 3, 4, '#5d667d'); P(c, X, Y, 3, 1, '#f0f4fa'); }
      }
      if (railR) {
        P(c, X + 13, Y, 3, 16, '#4b546a'); P(c, X + 14, Y, 2, 16, '#9aa4ba'); P(c, X + 15, Y, 1, 16, '#5d667d');
        if (ty % 2 === 0) { P(c, X + 13, Y, 3, 4, '#5d667d'); P(c, X + 13, Y, 3, 1, '#d8e0ec'); }
      }
      return;
    }
    if (ch === 'h') {
      /* shrine courtyard paving */
      P(c, X, Y, 16, 16, hv > 0.5 ? '#8d95a8' : '#868ea2');
      P(c, X, Y, 16, 1, '#b0b9cb'); P(c, X, Y + 15, 16, 1, '#565e75');
      P(c, X + ((tx + ty) % 2 ? 5 : 9), Y, 1, 16, '#565e75'); P(c, X, Y + 8, 16, 1, '#5f6880');
      P(c, X + 2, Y + 2, 3, 1, '#a4aec2'); P(c, X + 10, Y + 10, 3, 1, '#a4aec2');
      P(c, X + 1, Y + 10, 3, 2, '#4f8f5b'); P(c, X + 12, Y + 2, 2, 1, '#4f8f5b'); P(c, X + 13, Y + 3, 1, 2, '#3f7d4e');
      if (hv > 0.7) { P(c, X + 6, Y + 4, 1, 1, '#c4cde0'); P(c, X + 7, Y + 5, 1, 1, '#7f88a0'); }
      return;
    }
    if (ch === 'M') {
      /* northern mountains: varied faceted crags */
      var mb = ['#4d5873', '#545f7b', '#5a6582', '#48536e', '#586380'];
      P(c, X, Y, 16, 16, mb[Math.floor(hv * 5)]);
      var hv2 = hash(tx, ty, 117);
      var hv3 = hash(tx, ty, 123);
      /* main lit facet (position varies per tile) */
      var fx = Math.floor(hv2 * 5), fy = Math.floor(hv3 * 4);
      P(c, X + 1 + fx, Y + 1 + fy, 7 - (fx % 2), 2, '#7e89a6');
      P(c, X + 2 + fx, Y + 3 + fy, 4, 2, '#6c7894');
      P(c, X + 1 + fx, Y + 1 + fy, 2, 1, '#98a3be');
      /* dark underside chunk */
      var dx = 8 - Math.floor(hv3 * 5), dy = 8 + Math.floor(hv2 * 3);
      P(c, X + dx, Y + dy, 6, 2, '#3e4862'); P(c, X + dx + 1, Y + dy + 2, 4, 2, '#37415a');
      P(c, X + Math.max(0, dx - 8), Y + Math.min(12, dy + 2), 3, 1, '#333c55');
      /* angular strata depending on variant */
      if (hv < 0.34) {
        P(c, X + 2, Y + 9, 5, 1, '#434d67'); P(c, X + 3, Y + 10, 3, 1, '#3b455e');
        P(c, X + 10, Y + 2, 2, 4, '#48526d'); P(c, X + 12, Y + 4, 2, 2, '#3c4660');
        P(c, X + 8, Y + 3, 1, 3, '#333d56');
      } else if (hv < 0.67) {
        P(c, X + 9, Y + 8, 5, 1, '#434d67'); P(c, X + 10, Y + 9, 3, 2, '#39435c');
        P(c, X + 3, Y + 5, 1, 5, '#333d56'); P(c, X + 4, Y + 10, 3, 1, '#48526d');
        P(c, X + 12, Y + 11, 2, 2, '#343e57');
      } else {
        P(c, X + 4, Y + 6, 1, 4, '#343e57'); P(c, X + 5, Y + 9, 4, 1, '#3c4660');
        P(c, X + 10, Y + 11, 4, 2, '#3d4760'); P(c, X + 1, Y + 12, 3, 1, '#48526d');
        P(c, X + 7, Y + 2, 2, 2, '#39435c');
      }
      /* mossy seams and mineral flecks */
      if (hv3 > 0.52) { P(c, X + 5 + Math.floor(hv2 * 4), Y + 12, 3, 1, '#3f7d56'); P(c, X + 1, Y + 13, 2, 1, '#356b4c'); }
      if (hv2 > 0.8) { P(c, X + 6, Y + 5, 1, 1, '#a8c6d8'); P(c, X + 11, Y + 12, 1, 1, '#8fa8b8'); }
      /* exposed top ridge (snow-dusted near the peaks) */
      if (U !== 'M' && U !== 'X') {
        P(c, X, Y, 16, 1, '#b8c3da'); P(c, X, Y + 1, 16, 1, '#8e9ab8');
        if (ty <= 4) { P(c, X + 2, Y, 5, 2, '#e4ecf8'); P(c, X + 10, Y + 1, 4, 1, '#d8e2f2'); }
      }
      /* foot of cliff above walkable ground */
      if (Dn !== 'M' && Dn !== 'X') {
        P(c, X, Y + 13, 16, 3, '#39425c'); P(c, X, Y + 15, 16, 1, '#262e44');
        P(c, X + 2, Y + 13, 4, 1, '#55617c'); P(c, X + 10, Y + 14, 3, 1, '#4a5670');
      }
      if (waterN(Lf)) { P(c, X, Y, 2, 16, '#2d354e'); }
      if (waterN(Rt)) { P(c, X + 14, Y, 2, 16, '#262e44'); }
      return;
    }
    if (ch === 'T') {
      /* forest floor beneath canopies */
      P(c, X, Y, 16, 16, hv > 0.5 ? '#2e6b45' : '#2a6440');
      P(c, X + 2, Y + 3, 5, 2, '#255a3a'); P(c, X + 9, Y + 9, 5, 2, '#255a3a');
      P(c, X + 5, Y + 11, 3, 1, '#3a7a4c'); P(c, X + 11, Y + 4, 2, 1, '#3a7a4c');
      if (hv > 0.78) { P(c, X + 12, Y + 12, 2, 1, '#8a7a42'); P(c, X + 3, Y + 6, 1, 1, '#6d5a36'); }
      return;
    }
    if (ch === 't' || ch === 'R') {
      if (ch === 'R' && (U === 'M' || Dn === 'M' || Lf === 'M' || Rt === 'M' || U === 'X' || Dn === 'X' || Lf === 'X' || Rt === 'X')) {
        /* boulder resting on mountain stone */
        P(c, X, Y, 16, 16, ['#4d5873', '#545f7b', '#5a6582', '#48536e', '#586380'][Math.floor(hv * 5)]);
        P(c, X + 1, Y + 1, 7, 2, '#7e89a6'); P(c, X + 2, Y + 3, 4, 2, '#6c7894');
        P(c, X + 8, Y + 9, 6, 2, '#3e4862'); P(c, X + 2, Y + 11, 3, 1, '#39435c');
        return;
      }
      P(c, X, Y, 16, 16, '#348a50');
      P(c, X + 3, Y + 5, 5, 2, '#2c7d4c'); P(c, X + 9, Y + 11, 4, 2, '#2c7d4c');
      P(c, X + 7, Y + 2, 1, 2, '#63c46a'); P(c, X + 2, Y + 12, 1, 2, '#63c46a');
      return;
    }
    if (ch === 'X') {
      /* dark tower wall */
      P(c, X, Y, 16, 16, '#232b44');
      for (var ry = 0; ry < 16; ry += 5) {
        var off = ((ty * 3 + Math.floor(ry / 5)) % 2) ? 4 : 0;
        for (var rx = -off; rx < 16; rx += 8) {
          var bh = hash(tx * 8 + rx, ty * 8 + ry, 31);
          P(c, X + Math.max(0, rx), Y + ry, Math.min(8, 16 - Math.max(0, rx)), 4, bh > 0.55 ? '#2f3955' : (bh > 0.25 ? '#28314c' : '#343f5e'));
          P(c, X + Math.max(0, rx), Y + ry, Math.min(8, 16 - Math.max(0, rx)), 1, '#465378');
          P(c, X + Math.max(0, rx), Y + ry + 4, Math.min(8, 16 - Math.max(0, rx)), 1, '#131a2e');
        }
      }
      /* moss and a few dim arrow slits */
      if (hv > 0.55) { P(c, X + 1, Y + 12, 2, 4, '#3a6a4c'); P(c, X + 2, Y + 14, 1, 2, '#2c5540'); }
      if (hv < 0.2 && ty === 0) { P(c, X + 7, Y + 5, 2, 6, '#0c1122'); P(c, X + 8, Y + 6, 1, 3, '#3fa0c4'); }
      return;
    }
    /* default: mossy void */
    P(c, X, Y, 16, 16, '#1d3a30');
  }

  /* ---------------- F1: Overgrown Ruins ---------------- */
  function paintF1Tile(c, map, tx, ty, ch, X, Y, g, U, Dn, Lf, Rt) {
    var hv = hash(tx, ty, 201), i, bx, by;
    if (ch === ',' || ch === 'T' || ch === 't' || ch === 'R') {
      if (ch !== ',') {
        P(c, X, Y, 16, 16, '#2d6a48');
        P(c, X + 2, Y + 4, 5, 2, '#255a3e'); P(c, X + 9, Y + 10, 4, 2, '#255a3e');
        return;
      }
      var gb = ['#3f9856', '#398f52', '#44a05b', '#3a9454'];
      P(c, X, Y, 16, 16, gb[Math.floor(hv * 4)]);
      for (i = 0; i < 3; i++) P(c, X + Math.floor(hash(tx, ty, 210 + i) * 13), Y + Math.floor(hash(tx, ty, 220 + i) * 13), 2, 1, '#348650');
      for (i = 0; i < 6; i++) {
        bx = X + Math.floor(hash(tx, ty, 230 + i) * 15); by = Y + 1 + Math.floor(hash(tx, ty, 240 + i) * 13);
        if (i % 2) { P(c, bx, by, 1, 2, '#6dc26c'); P(c, bx + 1, by + 1, 1, 1, '#8fdc78'); }
        else { P(c, bx, by, 1, 1, '#2c7f4a'); P(c, bx + 1, by + 1, 1, 2, '#58b25e'); }
      }
      if (hv > 0.78) { P(c, X + 9, Y + 5, 3, 2, '#7d8b8a'); P(c, X + 10, Y + 4, 1, 1, '#a4b2ae'); }
      if (hv < 0.12) { P(c, X + 4, Y + 9, 1, 1, '#fff6c4'); P(c, X + 5, Y + 10, 1, 1, '#ffe36e'); }
      return;
    }
    if (ch === 'p' || ch === 'R') {
      P(c, X, Y, 16, 16, '#5d6c6a');
      P(c, X, Y, 16, 1, '#7f8f8b'); P(c, X, Y + 15, 16, 1, '#3c4a4c');
      P(c, X + 8, Y, 1, 16, '#44524f');
      if (hv > 0.5) P(c, X + 2, Y + 11, 3, 2, '#4f8f58');
      return;
    }
    if (ch === '#') {
      /* mossy ruined stone wall */
      P(c, X, Y, 16, 16, '#2b3a40');
      for (var ry = 0; ry < 16; ry += 5) {
        var off = ((ty * 2 + Math.floor(ry / 5)) % 2) ? 4 : 0;
        for (var rx = -off; rx < 16; rx += 8) {
          var sx = X + Math.max(0, rx), sw = Math.min(8, 16 - Math.max(0, rx));
          var bh = hash(tx * 8 + rx, ty * 8 + ry, 47);
          P(c, sx, Y + ry, sw, 4, bh > 0.6 ? '#37494d' : (bh > 0.3 ? '#314247' : '#3d5054'));
          P(c, sx, Y + ry, sw, 1, '#566d6c');
          P(c, sx, Y + ry + 4, sw, 1, '#1b262c');
        }
      }
      if (hv > 0.35) { P(c, X + 1 + Math.floor(hv * 6), Y + 10, 2, 4, '#3d7d50'); P(c, X + 2 + Math.floor(hv * 6), Y + 13, 1, 2, '#2f6742'); }
      if (hv < 0.25) { P(c, X + 10, Y + 2, 2, 2, '#2a5e44'); P(c, X + 11, Y + 4, 1, 3, '#3d7d50'); }
      if (hv > 0.7) { P(c, X + 4, Y + 6, 1, 3, '#18222a'); P(c, X + 9, Y + 11, 1, 2, '#18222a'); }
      if (!baseWallCh(Dn) && Dn !== '') { P(c, X, Y + 14, 16, 2, '#19242c'); P(c, X, Y + 13, 16, 1, '#465b5e'); }
      if (!baseWallCh(U) && U !== '') { P(c, X, Y, 16, 1, '#6b8484'); P(c, X, Y + 1, 16, 1, '#4c6264'); }
      if (!baseWallCh(Lf) && Lf !== '') P(c, X, Y, 1, 16, '#5a7172');
      if (!baseWallCh(Rt) && Rt !== '') P(c, X + 15, Y, 1, 16, '#18232a');
      return;
    }
    /* ruined stone floor '.' */
    var fb = ['#667574', '#606f6e', '#6c7b7a'];
    P(c, X, Y, 16, 16, fb[Math.floor(hv * 3)]);
    P(c, X, Y + ((tx + ty) % 2 ? 7 : 5), 16, 1, '#435253');
    P(c, X + ((tx * 3 + ty) % 2 ? 6 : 10), Y, 1, 16, '#435253');
    P(c, X + 1, Y + 1, 4, 1, '#83938f'); P(c, X + 9, Y + 9, 4, 1, '#7d8d8a');
    if (hv > 0.6) { P(c, X + 2, Y + 9, 4, 2, '#4f8f58'); P(c, X + 3, Y + 8, 2, 1, '#65ad6a'); }
    if (hv < 0.22) { P(c, X + 11, Y + 3, 3, 2, '#566665'); P(c, X + 12, Y + 4, 1, 1, '#3e4d4f'); }
    if (hv > 0.8) { P(c, X + 6, Y + 12, 1, 1, '#a4b2ac'); P(c, X + 7, Y + 13, 2, 1, '#8f9e9a'); }
    if (hv < 0.08) { P(c, X + 4, Y + 6, 1, 1, '#ffe36e'); P(c, X + 5, Y + 5, 1, 1, '#fff7c4'); }
    floorShadow(c, X, Y, U, Lf, Rt, ['#3d4c4e', '#4a5a5b', '#56676a'], Dn);
  }

  /* ---------------- F2: Flooded Chambers ---------------- */
  function paintF2Tile(c, map, tx, ty, ch, X, Y, g, U, Dn, Lf, Rt) {
    var hv = hash(tx, ty, 301), i, drained = drainDone(g);
    if (ch === '~') {
      /* deep water */
      P(c, X, Y, 16, 16, hv > 0.5 ? '#0e2c4e' : '#0c2746');
      P(c, X + 1, Y + 3, 9, 2, '#0a1f3a'); P(c, X + 6, Y + 10, 8, 2, '#0a1f3a');
      P(c, X + 3, Y + 13, 5, 1, '#1a4a72'); P(c, X + 11, Y + 6, 3, 1, '#1a4a72');
      if (U !== '~' && U !== 'f' && U !== '') { P(c, X, Y, 16, 2, '#1b3e5c'); P(c, X, Y + 2, 16, 1, '#0a1f3a'); }
      if (Dn !== '~' && Dn !== 'f' && Dn !== '') P(c, X, Y + 14, 16, 2, '#1b3e5c');
      if (Lf !== '~' && Lf !== 'f' && Lf !== '') P(c, X, Y, 2, 16, '#1b3e5c');
      if (Rt !== '~' && Rt !== 'f' && Rt !== '') P(c, X + 14, Y, 2, 16, '#1b3e5c');
      return;
    }
    if (ch === 'f') {
      if (!drained) {
        /* shallow flooded floor with sunken tiles showing through */
        var wb = ['#1c5a7c', '#1a5374', '#1e5f82'];
        P(c, X, Y, 16, 16, wb[Math.floor(hv * 3)]);
        P(c, X + 1, Y + 1, 14, 14, '#21688c');
        P(c, X + 2, Y + 2, 12, 1, '#2c7a9c'); P(c, X + 2, Y + 12, 12, 1, '#2c7a9c');
        P(c, X + 2, Y + 2, 1, 11, '#2c7a9c'); P(c, X + 12, Y + 2, 1, 11, '#2c7a9c');
        /* faint sunken tiles */
        P(c, X + 5, Y + 5, 5, 5, '#1b5a7c');
        P(c, X + 4, Y + 3, 2, 1, '#4fa6c0'); P(c, X + 11, Y + 9, 2, 1, '#4fa6c0');
        if (hv > 0.7) { P(c, X + 3, Y + 11, 3, 1, '#3d8ea8'); }
        return;
      }
      /* drained wet flagstones */
      var df = ['#465a70', '#41556a', '#4b6078'];
      P(c, X, Y, 16, 16, df[Math.floor(hv * 3)]);
      P(c, X, Y, 16, 1, '#5f7690'); P(c, X, Y + 15, 16, 1, '#2c3a50');
      P(c, X + 7, Y, 1, 16, '#2f3f55'); P(c, X, Y + 7, 16, 1, '#2f3f55');
      P(c, X + 1, Y + 1, 4, 1, '#718aa4'); P(c, X + 9, Y + 9, 4, 1, '#6b849c');
      if (hv > 0.45) { P(c, X + 2, Y + 9, 5, 3, '#2c7c9a'); P(c, X + 3, Y + 9, 3, 1, '#7fd6e8'); P(c, X + 6, Y + 11, 1, 1, '#2c7c9a'); }
      if (hv < 0.2) { P(c, X + 9, Y + 2, 4, 2, '#356f8a'); P(c, X + 10, Y + 2, 2, 1, '#6fc6dc'); }
      if (hv > 0.72) { P(c, X + 2, Y + 4, 2, 1, '#4f9a6a'); }
      return;
    }
    if (ch === 'G' || ch === 'p') {
      /* raised walkway base under gates / pillars */
      P(c, X, Y, 16, 16, '#465a70');
      P(c, X, Y, 16, 1, '#6d8aa6'); P(c, X, Y + 15, 16, 1, '#24354b');
      P(c, X + 7, Y, 1, 16, '#2f4359'); P(c, X, Y + 7, 16, 1, '#2f4359');
      P(c, X + 1, Y + 1, 4, 1, '#7b98b4'); P(c, X + 9, Y + 9, 4, 1, '#6b88a4');
      if (hv > 0.6) { P(c, X + 2, Y + 9, 4, 2, '#2c6f8a'); P(c, X + 3, Y + 9, 2, 1, '#6fc6dc'); }
      return;
    }
    if (ch === '#') {
      /* wet flooded chamber wall */
      P(c, X, Y, 16, 16, '#1b2a42');
      for (var ry = 0; ry < 16; ry += 5) {
        var off = ((ty * 2 + Math.floor(ry / 5)) % 2) ? 4 : 0;
        for (var rx = -off; rx < 16; rx += 8) {
          var sx = X + Math.max(0, rx), sw = Math.min(8, 16 - Math.max(0, rx));
          var bh = hash(tx * 8 + rx, ty * 8 + ry, 61);
          P(c, sx, Y + ry, sw, 4, bh > 0.6 ? '#2a3f5c' : (bh > 0.3 ? '#253854' : '#2f4564'));
          P(c, sx, Y + ry, sw, 1, '#48688a');
          P(c, sx, Y + ry + 4, sw, 1, '#0e1a2c');
        }
      }
      if (hv > 0.5) { P(c, X + 3 + Math.floor(hv * 5), Y + 2, 1, 5, '#2e7c96'); P(c, X + 4 + Math.floor(hv * 5), Y + 5, 2, 1, '#3fa0b8'); }
      if (hv < 0.3) { P(c, X + 10, Y + 9, 2, 4, '#1f5a6e'); P(c, X + 11, Y + 12, 1, 2, '#2e7c96'); }
      if (hv > 0.72) { P(c, X + 2, Y + 11, 3, 1, '#3fa0b8'); P(c, X + 3, Y + 10, 1, 1, '#8fe0f0'); }
      if (!baseWallCh(Dn) && Dn !== '') { P(c, X, Y + 14, 16, 2, '#0c1628'); }
      if (!baseWallCh(U) && U !== '') { P(c, X, Y, 16, 1, '#4c6c8e'); P(c, X, Y + 1, 16, 1, '#31496a'); }
      if (!baseWallCh(Lf) && Lf !== '') P(c, X, Y, 1, 16, '#3a5678');
      if (!baseWallCh(Rt) && Rt !== '') P(c, X + 15, Y, 1, 16, '#0e1a2c');
      return;
    }
    /* raised walkway '.' */
    var wb2 = ['#3a4e66', '#35485f', '#3f546d'];
    P(c, X, Y, 16, 16, wb2[Math.floor(hv * 3)]);
    P(c, X, Y, 16, 1, '#6d8aa6'); P(c, X, Y + 15, 16, 1, '#22334a');
    P(c, X + 7, Y, 1, 16, '#263850'); P(c, X, Y + 7, 16, 1, '#263850');
    P(c, X + 1, Y + 1, 5, 1, '#5b7690'); P(c, X + 9, Y + 9, 5, 1, '#57728c');
    if (hv > 0.55) { P(c, X + 3, Y + 10, 4, 2, '#1f5a72'); P(c, X + 4, Y + 10, 2, 1, '#5fc0d8'); }
    if (hv < 0.2) { P(c, X + 1, Y + 1, 1, 3, '#3fb6c4'); P(c, X + 2, Y + 2, 1, 1, '#9ff0f4'); }
    /* rim against flood water */
    if (U === 'f' || U === '~') { P(c, X, Y, 16, 2, '#7fa3be'); P(c, X, Y + 2, 18 - 2, 1, '#2b4058'); }
    if (Dn === 'f' || Dn === '~') { P(c, X, Y + 14, 16, 2, '#1a2a40'); }
    if (Lf === 'f' || Lf === '~') { P(c, X, Y, 2, 16, '#6d8aa6'); P(c, X + 2, Y, 1, 16, '#2b4058'); }
    if (Rt === 'f' || Rt === '~') { P(c, X + 14, Y, 2, 16, '#1a2a40'); }
    floorShadow(c, X, Y, U, Lf, Rt, ['#22334a', '#2b3f58', '#334a64'], Dn);
  }

  /* ---------------- F3: Ancient Barracks ---------------- */
  function paintF3Tile(c, map, tx, ty, ch, X, Y, g, U, Dn, Lf, Rt) {
    var hv = hash(tx, ty, 401), i;
    if (ch === '=' || ch === 'G' || ch === 'p' || ch === 'b' || ch === 't' || ch === 'd') {
      if (ch === 'p') {
        P(c, X, Y, 16, 16, '#5d5a5e'); P(c, X, Y, 16, 1, '#8a837e'); P(c, X, Y + 15, 16, 1, '#33303a');
        P(c, X + 7, Y, 1, 16, '#3c3840'); return;
      }
      /* wooden plank floor */
      var wb = ['#8a5a36', '#835432', '#8f5e39'];
      P(c, X, Y, 16, 16, wb[Math.floor(hv * 3)]);
      P(c, X, Y + 3, 16, 1, '#5a3822'); P(c, X, Y + 8, 16, 1, '#4f3020'); P(c, X, Y + 13, 16, 1, '#5a3822');
      P(c, X + ((tx + ty) % 2 ? 4 : 11), Y, 1, 16, '#6b452a');
      P(c, X + 2, Y + 1, 5, 1, '#a66e40'); P(c, X + 8, Y + 6, 4, 1, '#a66e40'); P(c, X + 3, Y + 10, 5, 1, '#996334'); P(c, X + 9, Y + 14, 4, 1, '#996334');
      P(c, X + 6, Y + 4, 1, 1, '#d8b37a'); P(c, X + 12, Y + 11, 1, 1, '#d8b37a');
      if (hv > 0.78) { P(c, X + 3, Y + 7, 3, 1, '#6b452a'); P(c, X + 4, Y + 8, 1, 1, '#5a3822'); }
      floorShadow(c, X, Y, U, Lf, Rt, ['#3a2a22', '#4a3428', '#5a4030'], Dn);
      return;
    }
    if (ch === 'r') {
      /* crimson runner */
      P(c, X, Y, 16, 16, '#a12b34');
      P(c, X + 2, Y, 12, 16, '#b4363e');
      P(c, X + 2, Y, 1, 16, '#d85a52'); P(c, X + 13, Y, 1, 16, '#7a1e2a');
      P(c, X, Y, 2, 16, '#e0b04a'); P(c, X + 14, Y, 2, 16, '#c8943a');
      P(c, X, Y, 1, 16, '#ffe08a'); P(c, X + 15, Y, 1, 16, '#8a6424');
      /* gold diamond motif */
      P(c, X + 7, Y + 5, 2, 1, '#ffd86a'); P(c, X + 6, Y + 6, 4, 4, '#d8a23e'); P(c, X + 7, Y + 10, 2, 1, '#ffd86a');
      P(c, X + 7, Y + 7, 2, 2, '#ffe9a8'); P(c, X + 8, Y + 8, 1, 1, '#a12b34');
      floorShadow(c, X, Y, U, Lf, Rt, ['#4a1a24', '#5c222c', '#6c2830'], Dn);
      return;
    }
    if (ch === '#') {
      /* warm stone barracks wall */
      P(c, X, Y, 16, 16, '#2a2933');
      for (var ry = 0; ry < 16; ry += 5) {
        var off = ((ty * 2 + Math.floor(ry / 5)) % 2) ? 4 : 0;
        for (var rx = -off; rx < 16; rx += 8) {
          var sx = X + Math.max(0, rx), sw = Math.min(8, 16 - Math.max(0, rx));
          var bh = hash(tx * 8 + rx, ty * 8 + ry, 71);
          P(c, sx, Y + ry, sw, 4, bh > 0.6 ? '#3a3742' : (bh > 0.3 ? '#34323d' : '#403c48'));
          P(c, sx, Y + ry, sw, 1, '#5c5662');
          P(c, sx, Y + ry + 4, sw, 1, '#15141c');
        }
      }
      if (hv > 0.62) { P(c, X + 2, Y + 1, 12, 1, '#6a5a4a'); P(c, X + 3, Y + 2, 10, 1, '#4a3e36'); }
      if (!baseWallCh(Dn) && Dn !== '') { P(c, X, Y + 14, 16, 2, '#111018'); }
      if (!baseWallCh(U) && U !== '') { P(c, X, Y, 16, 1, '#6a6470'); P(c, X, Y + 1, 16, 1, '#46424e'); }
      if (!baseWallCh(Lf) && Lf !== '') P(c, X, Y, 1, 16, '#4c4854');
      if (!baseWallCh(Rt) && Rt !== '') P(c, X + 15, Y, 1, 16, '#111018');
      return;
    }
    /* stone slab floor '.' */
    var fb = ['#5d5a5e', '#575458', '#636065'];
    P(c, X, Y, 16, 16, fb[Math.floor(hv * 3)]);
    P(c, X, Y + 7, 16, 1, '#3a363e'); P(c, X + ((tx + ty) % 2 ? 6 : 10), Y, 1, 16, '#3a363e');
    P(c, X + 1, Y + 1, 4, 1, '#807a7c'); P(c, X + 9, Y + 9, 4, 1, '#7a7476');
    if (hv < 0.2) { P(c, X + 4, Y + 4, 3, 1, '#48444c'); P(c, X + 5, Y + 5, 1, 1, '#48444c'); }
    if (hv > 0.82) { P(c, X + 3, Y + 10, 2, 2, '#6d5a48'); }
    floorShadow(c, X, Y, U, Lf, Rt, ['#2c2832', '#393540', '#46424e'], Dn);
  }

  /* ---------------- F4: Arcane Laboratory ---------------- */
  function paintF4Tile(c, map, tx, ty, ch, X, Y, g, U, Dn, Lf, Rt) {
    var hv = hash(tx, ty, 501), i;
    if (ch === 'p' || ch === 'v' || ch === 'x') {
      /* dark machinery plinth under props */
      P(c, X, Y, 16, 16, '#20203f');
      P(c, X, Y, 16, 1, '#43507c'); P(c, X + 7, Y, 1, 16, '#15162c'); P(c, X, Y + 7, 16, 1, '#15162c');
      P(c, X + 2, Y + 2, 3, 1, '#353a6a'); P(c, X + 10, Y + 10, 3, 1, '#353a6a');
      if (ch === 'v' || ch === 'x') { P(c, X + 5, Y + 5, 4, 4, '#2a3a58'); P(c, X + 6, Y + 6, 1, 1, '#4fd6e6'); }
      return;
    }
    if (ch === ':') {
      /* brass and teal corridor plating */
      P(c, X, Y, 16, 16, '#3e3b66');
      P(c, X, Y, 16, 1, '#7d74b4'); P(c, X, Y + 15, 16, 1, '#1c1936');
      P(c, X + 7, Y, 1, 16, '#262247'); P(c, X, Y + 7, 16, 1, '#262247');
      P(c, X + 1, Y + 1, 5, 1, '#635a9a'); P(c, X + 9, Y + 9, 5, 1, '#5c5490');
      /* rivets */
      P(c, X + 2, Y + 2, 1, 1, '#e6c46a'); P(c, X + 12, Y + 2, 1, 1, '#e6c46a');
      P(c, X + 2, Y + 12, 1, 1, '#e6c46a'); P(c, X + 12, Y + 12, 1, 1, '#e6c46a');
      /* center circuit glow */
      P(c, X + 6, Y + 6, 4, 1, '#4fd6e6'); P(c, X + 6, Y + 9, 4, 1, '#4fd6e6');
      if (hv > 0.5) P(c, X + 4, Y + 8, 1, 1, '#c85cd6');
      if (U === '#' || U === 'p') { P(c, X, Y, 16, 2, '#171632'); }
      return;
    }
    if (ch === '#') {
      /* plum dungeon-lab wall with brass pipes */
      P(c, X, Y, 16, 16, '#241d3c');
      for (var ry = 0; ry < 16; ry += 5) {
        var off = ((ty * 2 + Math.floor(ry / 5)) % 2) ? 4 : 0;
        for (var rx = -off; rx < 16; rx += 8) {
          var sx = X + Math.max(0, rx), sw = Math.min(8, 16 - Math.max(0, rx));
          var bh = hash(tx * 8 + rx, ty * 8 + ry, 81);
          P(c, sx, Y + ry, sw, 4, bh > 0.6 ? '#33295a' : (bh > 0.3 ? '#2d244f' : '#392e62'));
          P(c, sx, Y + ry, sw, 1, '#5e4d92');
          P(c, sx, Y + ry + 4, sw, 1, '#120e22');
        }
      }
      /* horizontal brass pipe on some rows */
      var pipeRow = (ty + Math.floor(tx / 4)) % 3 === 0;
      if (pipeRow) {
        P(c, X, Y + 6, 16, 3, '#3a2412'); P(c, X, Y + 6, 16, 1, '#d89a46'); P(c, X, Y + 8, 16, 1, '#8a5a26');
        if (tx % 3 === 0) { P(c, X + 6, Y + 5, 3, 5, '#f0c86a'); P(c, X + 7, Y + 6, 1, 3, '#6a4218'); }
      } else if (hv > 0.6) {
        P(c, X + 7, Y + 8, 2, 5, '#4fd6e6'); P(c, X + 7, Y + 8, 2, 1, '#d8fbff');
      }
      if (hv < 0.24) { P(c, X + 10, Y + 2, 3, 3, '#1a1430'); P(c, X + 11, Y + 3, 1, 1, '#c85cd6'); }
      if (!baseWallCh(Dn) && Dn !== '') P(c, X, Y + 14, 16, 2, '#0e0b1e');
      if (!baseWallCh(U) && U !== '') { P(c, X, Y, 16, 1, '#6a5aa0'); P(c, X, Y + 1, 16, 1, '#443870'); }
      if (!baseWallCh(Lf) && Lf !== '') P(c, X, Y, 1, 16, '#4a3d7e');
      if (!baseWallCh(Rt) && Rt !== '') P(c, X + 15, Y, 1, 16, '#0e0b1e');
      return;
    }
    /* indigo arcane floor tile '.' */
    var fb = ['#2d2f5c', '#2a2c56', '#313465'];
    P(c, X, Y, 16, 16, fb[Math.floor(hv * 3)]);
    P(c, X, Y, 16, 1, '#454b84'); P(c, X, Y + 15, 16, 1, '#171936');
    P(c, X + 15, Y, 1, 16, '#1c1e42'); P(c, X, Y + 15, 1, 1, '#171936');
    /* inner inlaid diamond */
    P(c, X + 7, Y + 4, 2, 1, '#40488a'); P(c, X + 6, Y + 5, 4, 1, '#4c559c'); P(c, X + 5, Y + 6, 6, 1, '#40488a');
    P(c, X + 5, Y + 9, 6, 1, '#40488a'); P(c, X + 6, Y + 10, 4, 1, '#4c559c'); P(c, X + 7, Y + 11, 2, 1, '#40488a');
    if (hv > 0.72) { P(c, X + 7, Y + 7, 2, 2, '#4fd6e6'); P(c, X + 7, Y + 7, 1, 1, '#d8fbff'); }
    else if (hv < 0.18) { P(c, X + 7, Y + 7, 2, 2, '#c85cd6'); P(c, X + 8, Y + 7, 1, 1, '#ffe0ff'); }
    else { P(c, X + 7, Y + 7, 2, 2, '#24264c'); }
    floorShadow(c, X, Y, U, Lf, Rt, ['#151632', '#1f2044', '#282a54'], Dn);
  }

  /* ---------------- F5: Crystal Sanctuary ---------------- */
  function paintF5Tile(c, map, tx, ty, ch, X, Y, g, U, Dn, Lf, Rt) {
    var hv = hash(tx, ty, 601), i, bx, by;
    if (ch === 'o') {
      /* reflecting pool */
      P(c, X, Y, 16, 16, '#0b2242');
      P(c, X + 1, Y + 1, 14, 14, '#103158');
      P(c, X + 2, Y + 2, 12, 12, '#164070');
      P(c, X + 3, Y + 3, 6, 2, '#1f5488'); P(c, X + 8, Y + 9, 5, 2, '#1f5488');
      /* rim on outer edges */
      var rim = '#5f6fa8', rimHi = '#a6b4e0', rimD = '#2a345e';
      if (U !== 'o') { P(c, X, Y, 16, 2, rim); P(c, X, Y, 16, 1, rimHi); }
      if (Dn !== 'o') { P(c, X, Y + 14, 16, 2, rimD); }
      if (Lf !== 'o') { P(c, X, Y, 2, 16, rim); P(c, X, Y, 1, 16, rimHi); }
      if (Rt !== 'o') { P(c, X + 14, Y, 2, 16, rimD); }
      if (hv > 0.5) { P(c, X + 4, Y + 6, 2, 1, '#4fd6e6'); P(c, X + 10, Y + 4, 1, 1, '#e0ffff'); }
      return;
    }
    if (ch === 'V' || ch === 'p') {
      /* sanctuary floor beneath crystal clusters and columns */
      P(c, X, Y, 16, 16, '#171d40');
      P(c, X, Y, 16, 1, '#2c396c'); P(c, X + 7, Y, 1, 16, '#10152f');
      P(c, X + 2, Y + 2, 3, 1, '#2a3768'); P(c, X + 10, Y + 10, 3, 1, '#2a3768');
      if (hv > 0.6) { P(c, X + 11, Y + 4, 1, 1, '#5fd6e6'); P(c, X + 3, Y + 11, 1, 1, '#b49cf4'); }
      return;
    }
    if (ch === '#') {
      /* deep blue sanctuary wall with crystal veins */
      P(c, X, Y, 16, 16, '#151b36');
      for (var ry = 0; ry < 16; ry += 5) {
        var off = ((ty * 2 + Math.floor(ry / 5)) % 2) ? 4 : 0;
        for (var rx = -off; rx < 16; rx += 8) {
          var sx = X + Math.max(0, rx), sw = Math.min(8, 16 - Math.max(0, rx));
          var bh = hash(tx * 8 + rx, ty * 8 + ry, 91);
          P(c, sx, Y + ry, sw, 4, bh > 0.6 ? '#222c54' : (bh > 0.3 ? '#1c2548' : '#28335e'));
          P(c, sx, Y + ry, sw, 1, '#46558c');
          P(c, sx, Y + ry + 4, sw, 1, '#0a0e20');
        }
      }
      if (hv > 0.55) { P(c, X + 3 + Math.floor(hv * 5), Y + 2, 1, 4, '#3f8aa8'); P(c, X + 4 + Math.floor(hv * 5), Y + 5, 2, 1, '#6fd6e6'); }
      if (hv < 0.24) { P(c, X + 8, Y + 9, 2, 3, '#4a3a9a'); P(c, X + 9, Y + 10, 1, 2, '#9a8cf0'); }
      if (hv > 0.8) { P(c, X + 2, Y + 8, 1, 1, '#ffd35a'); P(c, X + 12, Y + 3, 1, 1, '#e0ffff'); }
      if (!baseWallCh(Dn) && Dn !== '') { P(c, X, Y + 14, 16, 2, '#080c1c'); }
      if (!baseWallCh(U) && U !== '') { P(c, X, Y, 16, 1, '#5a6ba8'); P(c, X, Y + 1, 16, 1, '#34437a'); }
      if (!baseWallCh(Lf) && Lf !== '') P(c, X, Y, 1, 16, '#3c4c84');
      if (!baseWallCh(Rt) && Rt !== '') P(c, X + 15, Y, 1, 16, '#080c1c');
      return;
    }
    if (ch === ':') {
      /* central luminous mosaic road */
      P(c, X, Y, 16, 16, '#27407e');
      P(c, X, Y, 16, 1, '#5a7ac0'); P(c, X, Y + 15, 16, 1, '#132048');
      P(c, X + 7, Y, 1, 16, '#1a2c5e'); P(c, X, Y + 7, 16, 1, '#1a2c5e');
      /* mosaic diamond */
      P(c, X + 7, Y + 3, 2, 1, '#6fd0e0'); P(c, X + 5, Y + 4, 6, 1, '#8fe6f0'); P(c, X + 4, Y + 5, 8, 1, '#ffd35a');
      P(c, X + 4, Y + 10, 8, 1, '#ffd35a'); P(c, X + 5, Y + 11, 6, 1, '#8fe6f0'); P(c, X + 7, Y + 12, 2, 1, '#6fd0e0');
      P(c, X + 6, Y + 6, 4, 4, '#3a5aa8'); P(c, X + 7, Y + 7, 2, 2, '#aef4ff'); P(c, X + 7, Y + 7, 1, 1, '#ffffff');
      if ((tx === 9) && (ty % 2 === 0)) { P(c, X + 1, Y + 7, 2, 2, '#ffd35a'); P(c, X + 13, Y + 7, 2, 2, '#ffd35a'); }
      if ((tx === 10) && (ty % 2 === 1)) { P(c, X + 1, Y + 7, 2, 2, '#ffd35a'); P(c, X + 13, Y + 7, 2, 2, '#ffd35a'); }
      floorShadow(c, X, Y, U, Lf, Rt, ['#0d1430', '#141c42', '#1b2654'], Dn);
      return;
    }
    /* starry floor '.' */
    var fb = ['#141a3c', '#171e44', '#111735'];
    P(c, X, Y, 16, 16, fb[Math.floor(hv * 3)]);
    P(c, X, Y, 16, 1, '#252f5c'); P(c, X + 15, Y, 1, 16, '#0c112a');
    /* constellation lines and stars */
    if (hv > 0.72) { P(c, X + 4, Y + 4, 1, 1, '#8fb8e8'); P(c, X + 5, Y + 5, 1, 1, '#3a4a86'); P(c, X + 6, Y + 6, 1, 1, '#8fb8e8'); }
    if (hv < 0.22) { P(c, X + 10, Y + 9, 1, 1, '#b8d8ff'); P(c, X + 9, Y + 10, 1, 1, '#3a4a86'); P(c, X + 8, Y + 11, 1, 1, '#b8d8ff'); }
    for (i = 0; i < 3; i++) {
      bx = X + 2 + Math.floor(hash(tx, ty, 610 + i) * 12); by = Y + 2 + Math.floor(hash(tx, ty, 620 + i) * 12);
      P(c, bx, by, 1, 1, i === 0 && hv > 0.5 ? '#ffffff' : '#7f9fe0');
      if (i === 1 && hv > 0.8) { P(c, bx, by, 1, 1, '#ffd35a'); }
    }
    if (hv > 0.86) { P(c, X + 7, Y + 6, 1, 1, '#d8fbff'); P(c, X + 6, Y + 7, 1, 1, '#7fe6ff'); P(c, X + 8, Y + 7, 1, 1, '#7fe6ff'); P(c, X + 7, Y + 8, 1, 1, '#7fe6ff'); }
    if (hv < 0.1) { P(c, X + 3, Y + 5, 1, 1, '#b49cf4'); P(c, X + 12, Y + 11, 1, 1, '#5fd6e6'); }
    floorShadow(c, X, Y, U, Lf, Rt, ['#0a0f26', '#0f1632', '#151d40'], Dn);
  }

  var THEME_PAINTERS = {
    wild: paintWildTile,
    f1: paintF1Tile,
    f2: paintF2Tile,
    f3: paintF3Tile,
    f4: paintF4Tile,
    f5: paintF5Tile
  };

  function paintTile(c, map, tx, ty, X, Y, g) {
    var ch = map.rows[ty].charAt(tx);
    var U = ty > 0 ? map.rows[ty - 1].charAt(tx) : '';
    var Dn = ty < map.h - 1 ? map.rows[ty + 1].charAt(tx) : '';
    var Lf = tx > 0 ? map.rows[ty].charAt(tx - 1) : '';
    var Rt = tx < map.w - 1 ? map.rows[ty].charAt(tx + 1) : '';
    var fn = THEME_PAINTERS[map.theme];
    if (fn) fn(c, map, tx, ty, ch, X, Y, g, U, Dn, Lf, Rt);
  }

  function getBaseCanvas(map, g) {
    var drained = map.id === 'f2' && drainDone(g);
    var key = drained ? 'drained' : 'base';
    if (map._cache[key] !== undefined) return map._cache[key];
    var cv = null;
    if (canCanvas()) {
      try {
        var c1 = document.createElement('canvas');
        c1.width = map.w * TS; c1.height = map.h * TS;
        var x1 = c1.getContext('2d');
        if (x1) {
          var st = drained ? { flags: { drain: true } } : { flags: {} };
          for (var ty = 0; ty < map.h; ty++) {
            for (var tx = 0; tx < map.w; tx++) {
              paintTile(x1, map, tx, ty, tx * TS, ty * TS, st);
            }
          }
          cv = c1;
        }
      } catch (err) { cv = null; }
    }
    map._cache[key] = cv;
    return cv;
  }

  /* ------------------------------------------------------------------ *
   *  Animated ground + ambient light
   * ------------------------------------------------------------------ */
  function localDraw(ctx, ax, ay, fn) {
    if (ctx && typeof ctx.save === 'function' && typeof ctx.translate === 'function') {
      ctx.save(); ctx.translate(Math.round(ax), Math.round(ay)); fn(ctx); ctx.restore();
    } else fn(ctx);
  }

  function wavePixels(ctx, sx, sy, tx, ty, t, waveCol, hiCol) {
    for (var k = 0; k < 3; k++) {
      var ph = hash(tx, ty, 700 + k);
      var px = Math.floor((ph * 16 + t * (5 + k * 2)) % 16);
      var py = 1 + Math.floor(hash(tx, ty, 710 + k) * 13);
      P(ctx, sx + px, sy + py, 3, 1, waveCol);
      if (px + 3 > 16) P(ctx, sx + px - 16, sy + py, 3, 1, waveCol);
      P(ctx, sx + px, sy + py, 1, 1, hiCol);
    }
  }

  function foamAgainst(ctx, map, tx, ty, sx, sy, t) {
    var ch = map.rows[ty].charAt(tx);
    var U = ty > 0 ? map.rows[ty - 1].charAt(tx) : '';
    var Dn = ty < map.h - 1 ? map.rows[ty + 1].charAt(tx) : '';
    var Lf = tx > 0 ? map.rows[ty].charAt(tx - 1) : '';
    var Rt = tx < map.w - 1 ? map.rows[ty].charAt(tx + 1) : '';
    var landChars = 'S,whTtMRX:';
    var tick = Math.floor(t * 5);
    if (landChars.indexOf(U) >= 0) {
      for (var i = 0; i < 16; i++) {
        if (((i + tick + tx * 3) % 8) < 5) P(ctx, sx + i, sy + 1, 1, 1, i % 3 === 0 ? '#ffffff' : '#c8f4ff');
        if (((i + tick + tx * 3 + 2) % 8) < 2) P(ctx, sx + i, sy + 2, 1, 1, '#a8e8f8');
      }
    }
    if (landChars.indexOf(Dn) >= 0) {
      for (i = 0; i < 16; i++) {
        if (((i - tick + tx * 5) % 8 + 8) % 8 < 5) P(ctx, sx + i, sy + 14, 1, 1, i % 3 === 0 ? '#ffffff' : '#c8f4ff');
        if (((i - tick + tx * 5 + 3) % 8 + 8) % 8 < 2) P(ctx, sx + i, sy + 13, 1, 1, '#a8e8f8');
      }
    }
    if (landChars.indexOf(Lf) >= 0) {
      for (i = 0; i < 16; i++) {
        if (((i + tick + ty * 3) % 8) < 5) P(ctx, sx + 1, sy + i, 1, 1, i % 3 === 0 ? '#ffffff' : '#c8f4ff');
        if (((i + tick + ty * 3 + 2) % 8) < 2) P(ctx, sx + 2, sy + i, 1, 1, '#a8e8f8');
      }
    }
    if (landChars.indexOf(Rt) >= 0) {
      for (i = 0; i < 16; i++) {
        if (((i - tick + ty * 5) % 8 + 8) % 8 < 5) P(ctx, sx + 14, sy + i, 1, 1, i % 3 === 0 ? '#ffffff' : '#c8f4ff');
        if (((i - tick + ty * 5 + 3) % 8 + 8) % 8 < 2) P(ctx, sx + 13, sy + i, 1, 1, '#a8e8f8');
      }
    }
  }

  function drawAnimatedGround(ctx, map, camX, camY, t, g) {
    var tx0 = Math.max(0, Math.floor(camX / TS)), tx1 = Math.min(map.w - 1, Math.floor((camX + VIEW_W) / TS));
    var ty0 = Math.max(0, Math.floor(camY / TS)), ty1 = Math.min(map.h - 1, Math.floor((camY + VIEW_H) / TS));
    var theme = map.theme, drained = map.id === 'f2' && drainDone(g);
    for (var ty = ty0; ty <= ty1; ty++) {
      var row = map.rows[ty];
      for (var tx = tx0; tx <= tx1; tx++) {
        var ch = row.charAt(tx);
        var sx = tx * TS - camX, sy = ty * TS - camY;
        var hv = hash(tx, ty, 33);
        if (theme === 'wild') {
          if (ch === '~' || ch === 's') {
            wavePixels(ctx, sx, sy, tx, ty, t, ch === 's' ? '#3d8fbe' : '#57b4d0', ch === 's' ? '#8fd8f0' : '#bff4ff');
            foamAgainst(ctx, map, tx, ty, sx, sy, t);
            if (ch === 's' && hv > 0.72) {
              var gx = 2 + Math.floor(hash(tx, ty, 731) * 12);
              if (Math.sin(t * 2.2 + hv * 20) > 0.55) { P(ctx, sx + gx, sy + 6 + Math.floor(hv * 5), 1, 1, '#d8fbff'); P(ctx, sx + gx + 2, sy + 6 + Math.floor(hv * 5), 1, 1, '#d8fbff'); }
            }
          }
        } else if (theme === 'f2') {
          if (ch === '~') {
            wavePixels(ctx, sx, sy, tx, ty, t * 0.6, '#17466e', '#3d86ac');
          } else if (ch === 'f' && !drained) {
            wavePixels(ctx, sx, sy, tx, ty, t, '#3f9cba', '#c8f8ff');
            var phb = hash(tx, ty, 745);
            if (phb > 0.42) {
              var bx = 2 + Math.floor(hash(tx, ty, 746) * 12);
              var rise = (t * (5 + phb * 4) + phb * 16) % 16;
              var by = 15 - Math.floor(rise);
              P(ctx, sx + bx, sy + by, 2, 2, '#2a7c98');
              P(ctx, sx + bx, sy + by, 1, 1, '#bff6ff');
            }
            if (hv > 0.74) {
              var cxp = 3 + Math.floor(hash(tx, ty, 747) * 9);
              var cyp = 3 + Math.floor(hash(tx, ty, 748) * 9);
              var ca = (Math.floor(t * 2.4) + tx + ty) % 6;
              P(ctx, sx + cxp, sy + cyp, 2, 1, '#6fd0e8'); P(ctx, sx + cxp + (ca % 2), sy + cyp + 1, 2, 1, '#3f9cba');
            }
          } else if (ch === 'f' && drained) {
            if (hv > 0.35) {
              var pp = hash(tx, ty, 749);
              var gl = 0.5 + 0.5 * Math.sin(t * 2.0 + pp * 20);
              if (gl > 0.72) {
                var px2 = 3 + Math.floor(pp * 9), py2 = 3 + Math.floor(hash(tx, ty, 750) * 9);
                P(ctx, sx + px2, sy + py2, 2, 1, '#9fe6f4');
              }
            }
          }
        } else if (theme === 'f1') {
          /* drifting dappled light pixel */
          if (ch === '.' && hv > 0.86) {
            if (Math.sin(t * 1.6 + hv * 40) > 0.4) P(ctx, sx + 4 + Math.floor(hv * 70) % 8, sy + 4 + Math.floor(hv * 13), 2, 1, '#a8c890');
          }
        } else if (theme === 'f4') {
          if (ch === ':' || ch === '.' || ch === 'p' || ch === 'v' || ch === 'x') {
            if (hv > 0.62) {
              var pul = 0.5 + 0.5 * Math.sin(t * 3.2 + tx * 1.3 + ty * 0.7);
              if (pul > 0.6) P(ctx, sx + 7, sy + 7, 2, 2, '#6fe6f4');
              else if (pul < 0.18) P(ctx, sx + 7, sy + 7, 2, 2, '#c85cd6');
            }
          }
          if (ch === ':' && (tx * 3 + ty) % 2 === 0) {
            var cp = 0.5 + 0.5 * Math.sin(t * 4 + tx * 0.8 - ty * 0.5);
            P(ctx, sx + 6, sy + 7, 4, 1, cp > 0.5 ? '#7fe6ff' : '#3f8fb0');
          }
        } else if (theme === 'f5') {
          if (ch === 'o') {
            var gp = hash(tx, ty, 761);
            if (Math.sin(t * 1.8 + gp * 18) > 0.35) {
              var ox2 = 3 + Math.floor(gp * 9), oy2 = 3 + Math.floor(hash(tx, ty, 762) * 9);
              P(ctx, sx + ox2, sy + oy2, 1, 1, '#e0ffff');
              P(ctx, sx + ox2 - 1, sy + oy2, 1, 1, '#5fd6e6'); P(ctx, sx + ox2 + 1, sy + oy2, 1, 1, '#5fd6e6');
              P(ctx, sx + ox2, sy + oy2 - 1, 1, 1, '#5fd6e6'); P(ctx, sx + ox2, sy + oy2 + 1, 1, 1, '#5fd6e6');
            }
            if ((tx + ty) % 2 === 0) {
              var rr = 2 + ((t * 5 + gp * 8) % 9);
              var rx = Math.round(8 + Math.cos(tx * 1.7) * rr), ry = Math.round(8 + Math.sin(ty * 1.3) * rr * 0.7);
              if (rx > 2 && rx < 14 && ry > 2 && ry < 14) P(ctx, sx + rx, sy + ry, 1, 1, '#3f8fc0');
            }
          } else if (ch === '.' || ch === ':') {
            if (hv > 0.5) {
              var tw = Math.sin(t * 2.1 + hv * 30);
              if (tw > 0.55) {
                var tx2 = 2 + Math.floor(hash(tx, ty, 763) * 12), ty2 = 2 + Math.floor(hash(tx, ty, 764) * 12);
                P(ctx, sx + tx2, sy + ty2, 1, 1, tw > 0.9 ? '#ffffff' : (hv > 0.8 ? '#ffd35a' : '#8fd6f4'));
                if (tw > 0.93) { P(ctx, sx + tx2 - 1, sy + ty2, 1, 1, '#8fd6f4'); P(ctx, sx + tx2 + 1, sy + ty2, 1, 1, '#8fd6f4'); P(ctx, sx + tx2, sy + ty2 - 1, 1, 1, '#8fd6f4'); P(ctx, sx + tx2, sy + ty2 + 1, 1, 1, '#8fd6f4'); }
              }
            }
          }
        }
      }
    }
  }

  function getTorches(map) {
    if (map._torches) return map._torches;
    var list = [];
    var floorBelow = '.=r:G';
    for (var ty = 0; ty < map.h; ty++) {
      for (var tx = 0; tx < map.w; tx++) {
        if (map.rows[ty].charAt(tx) !== '#') continue;
        var Dn = ty + 1 < map.h ? map.rows[ty + 1].charAt(tx) : '';
        var Rt = tx + 1 < map.w ? map.rows[ty].charAt(tx + 1) : '';
        var Lf = tx > 0 ? map.rows[ty].charAt(tx - 1) : '';
        if (floorBelow.indexOf(Dn) < 0 && floorBelow.indexOf(Rt) < 0 && floorBelow.indexOf(Lf) < 0) continue;
        var ok = true;
        for (var k = 0; k < list.length; k++) {
          if (Math.abs(list[k].x - tx) <= 3 && Math.abs(list[k].y - ty) <= 4) { ok = false; break; }
        }
        if (!ok) continue;
        if (hash(tx, ty, 451) > 0.28) {
          list.push({ x: tx, y: ty });
          if (list.length >= 18) break;
        }
      }
      if (list.length >= 18) break;
    }
    map._torches = list;
    return list;
  }

  function drawTorches(ctx, map, camX, camY, t) {
    var list = getTorches(map);
    for (var i = 0; i < list.length; i++) {
      var sx = list[i].x * TS - camX, sy = list[i].y * TS - camY;
      if (sx < -28 || sx > VIEW_W + 12 || sy < -24 || sy > VIEW_H + 24) continue;
      var flick = Math.floor(t * 9 + i * 1.7) % 3;
      /* bracket */
      P(ctx, sx + 6, sy + 10, 4, 2, '#140f18'); P(ctx, sx + 7, sy + 8, 2, 4, '#5a3e26'); P(ctx, sx + 7, sy + 9, 1, 2, '#b98246');
      /* flame */
      P(ctx, sx + 5, sy + 5 + (flick % 2), 6, 4, '#b83a16');
      P(ctx, sx + 6, sy + 4 + (flick % 2), 4, 5, '#f07a22');
      P(ctx, sx + 7, sy + 5, 2, 3, '#ffd35a'); P(ctx, sx + 7, sy + 6, 1, 2, '#fff6c4');
      if (flick === 0) P(ctx, sx + 8, sy + 2, 1, 1, '#ffd35a');
      /* sparse dithered warm glow */
      for (var k = 0; k < 7; k++) {
        var gx = sx + 8 + Math.round(Math.cos(k * 0.9 + i) * (4 + k % 3 * 2));
        var gy = sy + 15 + (k % 4) * 2;
        if ((k + Math.floor(t * 6) + i) % 3 === 0) P(ctx, gx, gy, 1, 1, k % 2 ? '#7a4a22' : '#a8713a');
      }
    }
  }

  function drawLightShafts(ctx, camX, camY, t, theme) {
    var shafts = theme === 'f1'
      ? [{ x: 70, w: 20, s: 0 }, { x: 158, w: 26, s: 1 }, { x: 236, w: 18, s: 2 }, { x: 296, w: 16, s: 3 }]
      : [];
    for (var k = 0; k < shafts.length; k++) {
      var sh = shafts[k];
      var col = theme === 'f1' ? '#d2e8bc' : '#cfe4ff';
      for (var y = 0; y < VIEW_H; y += 3) {
        var wy = camY + y;
        var cx = sh.x - (wy - 120) * 0.24 + Math.sin(t * 0.45 + sh.s * 1.9) * 5 - camX;
        for (var dx = -sh.w; dx <= sh.w; dx += 2) {
          if ((((y / 3) | 0) + ((dx / 2) | 0) + sh.s) % 3 !== 0) continue;
          var px = Math.round(cx + dx);
          if (px < 0 || px >= VIEW_W) continue;
          P(ctx, px, y, 1, 1, col);
        }
      }
    }
  }

  function drawReactorGlow(ctx, camX, camY, t) {
    var cx = 10 * TS - camX, cy = 10 * TS - camY;
    var pulse = 0.5 + 0.5 * Math.sin(t * 2.4);
    for (var r = 22; r <= 48; r += 6) {
      for (var k = 0; k < 22; k++) {
        if ((k + Math.floor(t * 6)) % 4 !== 0) continue;
        var a = k / 22 * Math.PI * 2 + r * 0.11 + t * 0.3;
        var px = Math.round(cx + Math.cos(a) * r), py = Math.round(cy + Math.sin(a) * r * 0.72);
        if (px < 0 || px >= VIEW_W || py < 0 || py >= VIEW_H) continue;
        P(ctx, px, py, 2, 1, r < 32 ? (pulse > 0.5 ? '#7fe6ff' : '#b38cff') : '#5a3fa8');
      }
    }
  }

  function drawAmbientBack(ctx, map, camX, camY, t, g) {
    if (map.theme === 'f1') drawLightShafts(ctx, camX, camY, t, 'f1');
    if (map.theme === 'f2') drawLightShafts(ctx, camX, camY, t, 'f2');
    if (map.theme === 'f3') drawTorches(ctx, map, camX, camY, t);
    if (map.theme === 'f4') drawReactorGlow(ctx, camX, camY, t);
    if (map.theme === 'f5') {
      /* soft glow beneath the crystal dais */
      var cx = 9 * TS + 8 - camX, cy = 2 * TS + 8 - camY;
      if (cx > -80 && cx < VIEW_W + 80 && cy > -60 && cy < VIEW_H + 80) {
        var done = crystalDone(g), ready = tidekeeperDone(g);
        var col = done ? '#ffd35a' : (ready ? '#6fe0f0' : '#5a4aa8');
        for (var k = 0; k < 16; k++) {
          var a = k / 16 * Math.PI * 2 + t * 0.4;
          var px = Math.round(cx + Math.cos(a) * (22 + ((k + Math.floor(t * 4)) % 3) * 4));
          var py = Math.round(cy + 6 + Math.sin(a) * 9);
          if ((k + Math.floor(t * 5)) % 3 === 0) P(ctx, px, py, 1, 1, col);
        }
        if (done) {
          /* golden light spilling down from the restored crystal */
          var s5 = [{ x: 152, w: 16, s: 0, c: '#ffe08a' }, { x: 124, w: 10, s: 1, c: '#ffd35a' }, { x: 182, w: 10, s: 2, c: '#fff6c4' }];
          for (var si = 0; si < s5.length; si++) {
            var sh = s5[si];
            for (var yy = 0; yy < VIEW_H; yy += 3) {
              var wy5 = camY + yy;
              var cx5 = sh.x - (wy5 - 18) * 0.2 + Math.sin(t * 0.5 + sh.s * 1.7) * 4 - camX;
              for (var d5 = -sh.w; d5 <= sh.w; d5 += 2) {
                if ((((yy / 3) | 0) + ((d5 / 2) | 0) + sh.s) % 5 !== 0) continue;
                var px5 = Math.round(cx5 + d5);
                if (px5 < 0 || px5 >= VIEW_W) continue;
                P(ctx, px5, yy, 1, 1, sh.c);
              }
            }
          }
        }
      }
    }
  }

  function drawAmbientFront(ctx, map, camX, camY, t, g) {
    var i, ph, px, py, theme = map.theme;
    if (theme === 'wild') {
      /* fireflies / pollen */
      for (i = 0; i < 22; i++) {
        var wxp = (hash(i, 1, 811) * map.w * TS + Math.sin(t * 0.5 + i * 1.7) * 16 + t * (2 + i % 3)) % (map.w * TS);
        var wyp = (hash(i, 2, 812) * map.h * TS + Math.cos(t * 0.4 + i * 2.1) * 10) % (map.h * TS);
        px = Math.round(wxp - camX); py = Math.round(wyp - camY);
        if (px < 0 || px >= VIEW_W || py < 0 || py >= VIEW_H) continue;
        if (Math.sin(t * 2.2 + i * 1.3) > 0.3) {
          P(ctx, px, py, 1, 1, i % 3 === 0 ? '#ffffff' : '#e8ffb0');
          if (i % 4 === 0) P(ctx, px - 1, py, 1, 1, '#b8e87a');
        }
      }
      /* swaying canopy leaves */
      var tx0 = Math.max(0, Math.floor(camX / TS)), tx1 = Math.min(map.w - 1, Math.floor((camX + VIEW_W) / TS));
      var ty0 = Math.max(0, Math.floor(camY / TS)), ty1 = Math.min(map.h - 1, Math.floor((camY + VIEW_H) / TS));
      for (var ty = ty0; ty <= ty1; ty++) {
        for (var tx = tx0; tx <= tx1; tx++) {
          if (map.rows[ty].charAt(tx) !== 'T') continue;
          var sx = tx * TS - camX, sy = ty * TS - camY;
          var sw = Math.round(Math.sin(t * 1.7 + tx * 0.9 + ty * 1.3) * 2);
          if (hash(tx, ty, 823) > 0.45) {
            P(ctx, sx + 5 + sw, sy - 9 + Math.floor(hash(tx, ty, 824) * 6), 2, 1, '#8fdc78');
          }
          if (hash(tx, ty, 825) > 0.7) P(ctx, sx + 10 + sw, sy - 4, 1, 1, '#c8f09a');
        }
      }
    } else if (theme === 'f1') {
      for (i = 0; i < 24; i++) {
        wxp = (hash(i, 3, 831) * map.w * TS + Math.sin(t * 0.6 + i) * 14 + t * 3) % (map.w * TS);
        wyp = (hash(i, 4, 832) * map.h * TS + Math.sin(t * 0.7 + i * 1.9) * 12) % (map.h * TS);
        px = Math.round(wxp - camX); py = Math.round(wyp - camY);
        if (px < 0 || px >= VIEW_W || py < 0 || py >= VIEW_H) continue;
        if (Math.sin(t * 2 + i * 1.7) > 0.25) P(ctx, px, py, 1, 1, i % 4 === 0 ? '#fff6c4' : '#cfe6a8');
      }
      /* two butterflies */
      for (i = 0; i < 2; i++) {
        var bxw = (hash(i, 7, 833) * map.w * TS + Math.sin(t * 0.7 + i * 2.4) * 36 + t * 6) % (map.w * TS);
        var byw = (hash(i, 8, 834) * map.h * TS + Math.cos(t * 1.1 + i * 1.5) * 22) % (map.h * TS);
        px = Math.round(bxw - camX); py = Math.round(byw - camY);
        if (px < 2 || px > VIEW_W - 4 || py < 2 || py > VIEW_H - 4) continue;
        var flap = Math.sin(t * 14 + i) > 0;
        P(ctx, px, py, 2, 1, i ? '#fff6d0' : '#b8e8ff');
        if (flap) { P(ctx, px - 2, py - 1, 2, 2, i ? '#ffe36e' : '#8fd6f4'); P(ctx, px + 2, py - 1, 2, 2, i ? '#ffe36e' : '#8fd6f4'); }
      }
    } else if (theme === 'f2') {
      var drained = drainDone(g);
      for (i = 0; i < 20; i++) {
        wxp = (hash(i, 5, 841) * map.w * TS + Math.sin(t * 0.4 + i * 1.3) * 20 + t * 4) % (map.w * TS);
        wyp = (hash(i, 6, 842) * map.h * TS + (drained ? 0 : -((t * (4 + i % 3)) % 24))) % (map.h * TS);
        if (wyp < 0) wyp += map.h * TS;
        px = Math.round(wxp - camX); py = Math.round(wyp - camY);
        if (px < 0 || px >= VIEW_W || py < 0 || py >= VIEW_H) continue;
        if (Math.sin(t * 2.2 + i * 1.4) > 0.15) P(ctx, px, py, 1, 1, i % 3 === 0 ? '#bff6ff' : (drained ? '#5f9ab8' : '#6fd0e8'));
      }
      if (!drained) {
        /* cyan rune motes near the drain switch */
        var dx = 4 * TS + 8 - camX, dy = 10 * TS - camY;
        for (i = 0; i < 6; i++) {
          ph = (t * 0.6 + i / 6) % 1;
          px = Math.round(dx + Math.cos(i * 2.1 + t * 0.8) * (10 + i)); py = Math.round(dy - 12 - ph * 14);
          if (px > 0 && px < VIEW_W && py > 0 && py < VIEW_H && ph < 0.85) P(ctx, px, py, 1, 1, i % 2 ? '#bff6ff' : '#4fd6e6');
        }
      }
    } else if (theme === 'f3') {
      /* drifting embers and dust */
      for (i = 0; i < 18; i++) {
        wxp = (hash(i, 9, 851) * map.w * TS + Math.sin(t * 0.5 + i * 1.4) * 14 + t * 3) % (map.w * TS);
        wyp = (hash(i, 10, 852) * map.h * TS + (t * (3 + i % 4)) % (map.h * TS)) % (map.h * TS);
        px = Math.round(wxp - camX); py = Math.round(wyp - camY);
        if (px < 0 || px >= VIEW_W || py < 0 || py >= VIEW_H) continue;
        if (Math.sin(t * 3 + i * 1.9) > 0.35) P(ctx, px, py, 1, 1, i % 4 === 0 ? '#ffb04a' : '#a8713a');
      }
    } else if (theme === 'f4') {
      for (i = 0; i < 26; i++) {
        wxp = (hash(i, 11, 861) * map.w * TS + Math.sin(t * 0.7 + i * 1.2) * 18 + t * 5) % (map.w * TS);
        wyp = (hash(i, 12, 862) * map.h * TS + Math.cos(t * 0.6 + i * 2.0) * 16) % (map.h * TS);
        px = Math.round(wxp - camX); py = Math.round(wyp - camY);
        if (px < 0 || px >= VIEW_W || py < 0 || py >= VIEW_H) continue;
        if (Math.sin(t * 2.6 + i * 1.5) > 0.25) P(ctx, px, py, 1, 1, i % 3 === 0 ? '#b38cff' : (i % 3 === 1 ? '#6fe6f4' : '#ff9ae8'));
      }
      /* arc sparks above the reactor */
      var rcx = 10 * TS - camX, rcy = 6 * TS - camY;
      if (rcx > -60 && rcx < VIEW_W + 60 && rcy > -60 && rcy < VIEW_H + 60) {
        var f1 = Math.floor(t * 7) % 4;
        var sp = Math.sin(t * 9) > 0.2;
        if (sp) {
          P(ctx, rcx - 8 - f1, rcy, 2, 2, '#b38cff'); P(ctx, rcx - 4 - f1, rcy - 3 + f1, 2, 2, '#6fe6f4'); P(ctx, rcx + 6 + f1, rcy - 2, 2, 2, '#ff9ae8');
          P(ctx, rcx - 2 + f1, rcy - 5, 1, 1, '#ffffff');
        }
      }
    } else if (theme === 'f5') {
      for (i = 0; i < 28; i++) {
        wxp = (hash(i, 13, 871) * map.w * TS + Math.sin(t * 0.45 + i * 1.6) * 20) % (map.w * TS);
        wyp = (hash(i, 14, 872) * map.h * TS + Math.cos(t * 0.35 + i * 2.2) * 16 - t * (1 + i % 2)) % (map.h * TS);
        if (wyp < 0) wyp += map.h * TS;
        px = Math.round(wxp - camX); py = Math.round(wyp - camY);
        if (px < 0 || px >= VIEW_W || py < 0 || py >= VIEW_H) continue;
        if (Math.sin(t * 2.0 + i * 1.7) > 0.2) {
          P(ctx, px, py, 1, 1, i % 4 === 0 ? '#ffd35a' : (i % 4 === 1 ? '#b49cf4' : (i % 4 === 2 ? '#8fe6ff' : '#ffffff')));
        }
      }
    }
  }

  /* ------------------------------------------------------------------ *
   *  Arrow + event prop art
   * ------------------------------------------------------------------ */
  function arrowShape(c, x, y, dir, col) {
    var s = dir === 'down' ? 1 : -1;
    for (var i = 0; i < 3; i++) P(c, x - 1, y + s * (i - 4), 3, 1, col);
    P(c, x - 4, y, 9, 1, col);
    P(c, x - 2, y + s, 5, 1, col);
    P(c, x, y + s * 2, 1, 1, col);
  }
  function drawArrow(c, x, y, dir, col, hi) {
    arrowShape(c, x - 1, y, dir, '#141018'); arrowShape(c, x + 1, y, dir, '#141018');
    arrowShape(c, x, y - 1, dir, '#141018'); arrowShape(c, x, y + 1, dir, '#141018');
    arrowShape(c, x, y, dir, col);
    P(c, x - 1, y + (dir === 'down' ? -3 : -1), 1, 2, hi || '#fff6c4');
    if (dir === 'down') { P(c, x - 2, y, 1, 1, hi || '#fff6c4'); } else { P(c, x + 2, y, 1, 1, hi || '#fff6c4'); }
  }

  function drawChestProp(ctx, ax, ay, t) {
    localDraw(ctx, ax, ay, function (c) {
      E(c, 0, -1, 8, 2, '#101728');
      var bob = Math.round(Math.sin(t * 3 + ax * 0.07) * 1.2);
      /* body */
      P(c, -7, -10, 14, 10, '#2a1a12');
      P(c, -6, -9, 12, 8, '#8a5a2e');
      P(c, -6, -9, 12, 1, '#c08a4c');
      P(c, -6, -5, 12, 1, '#4a2c18');
      P(c, -6, -4, 12, 3, '#734a24');
      P(c, -5, -8, 2, 3, '#d8a85e');
      P(c, 3, -8, 2, 3, '#d8a85e');
      P(c, -5, -4, 1, 3, '#94653a'); P(c, 4, -4, 1, 3, '#5a3a1e');
      /* gold straps and lock */
      P(c, -6, -6, 12, 1, '#e0b04a'); P(c, -6, -4, 12, 1, '#c8943a');
      P(c, -1, -10, 3, 5, '#d8a23e'); P(c, -1, -10, 3, 1, '#ffe08a');
      P(c, -1, -7, 3, 2, '#6a4218'); P(c, 0, -6, 1, 1, '#2a1a10');
      P(c, -5, -10, 10, 1, '#e0b04a');
      /* glint */
      P(c, 0, -18 + bob, 1, 1, '#fff6c4'); P(c, -1, -17 + bob, 3, 1, '#ffd35a'); P(c, 0, -16 + bob, 1, 1, '#fff6c4');
      if (Math.sin(t * 4 + ax) > 0.7) P(c, 3, -19 + bob, 1, 1, '#ffffff');
    });
  }

  function drawDrainProp(ctx, ax, ay, t) {
    localDraw(ctx, ax, ay, function (c) {
      E(c, 0, -1, 8, 2, '#0c1828');
      P(c, -7, -6, 14, 6, '#0e1f34'); P(c, -6, -6, 12, 4, '#2a4560'); P(c, -6, -6, 12, 1, '#6d9ab8');
      P(c, -3, -13, 6, 8, '#1b3048'); P(c, -3, -13, 1, 8, '#7fa8c8'); P(c, 2, -12, 1, 7, '#12243a');
      /* lever bar */
      P(c, -1, -19, 2, 7, '#0c1626'); P(c, -1, -19, 1, 6, '#b8d8ec');
      P(c, -5, -21, 10, 3, '#14263e'); P(c, -4, -21, 8, 2, '#c8a05a'); P(c, -4, -21, 8, 1, '#ffe08a');
      /* glowing orb */
      var pulse = 0.5 + 0.5 * Math.sin(t * 4);
      D(c, 0, -21, 4, '#123c52'); D(c, 0, -21, 3, pulse > 0.5 ? '#4fd6e6' : '#3fb6cc');
      P(c, -1, -23, 2, 2, '#e0ffff'); P(c, 0, -24, 1, 1, '#ffffff');
      for (var k = 0; k < 4; k++) {
        var a = t * 1.4 + k * Math.PI / 2;
        var px = Math.round(Math.cos(a) * 9), py = Math.round(-20 + Math.sin(a) * 5);
        P(c, px, py, 1, 1, k % 2 ? '#bff6ff' : '#4fd6e6');
      }
    });
  }

  function drawFountainProp(ctx, ax, ay, t) {
    localDraw(ctx, ax, ay, function (c) {
      E(c, 0, -1, 14, 3, '#100f24');
      /* base and pedestal */
      P(c, -11, -7, 22, 7, '#161834'); P(c, -10, -6, 20, 5, '#343464'); P(c, -10, -6, 20, 1, '#7d7cb8');
      P(c, -8, -4, 16, 2, '#262650'); P(c, -3, -14, 6, 8, '#232348'); P(c, -2, -14, 2, 8, '#5a5c9a');
      /* bowl */
      P(c, -12, -21, 24, 3, '#191a3a'); P(c, -12, -21, 24, 1, '#b0b4e8'); P(c, -11, -19, 22, 3, '#4a5086');
      P(c, -10, -18, 20, 2, '#2f8fb0'); P(c, -9, -18, 18, 1, '#7fe0f4');
      /* animated water surface */
      for (var k = 0; k < 4; k++) {
        var wx = -9 + Math.floor((t * 9 + k * 5) % 18);
        P(c, wx, -18, 2, 1, k % 2 ? '#d8fbff' : '#bff6ff');
      }
      /* central spout */
      P(c, -2, -28, 4, 8, '#3a3d70'); P(c, -2, -28, 1, 8, '#9a9cd8'); P(c, -4, -30, 8, 3, '#4a5088'); P(c, -4, -30, 8, 1, '#d0d4f8');
      P(c, -1, -31, 2, 2, '#bff6ff');
      /* arcing streams + droplets */
      for (var s = -1; s <= 1; s += 2) {
        P(c, s * 3, -29, 1, 1, '#d8fbff'); P(c, s * 5, -27, 1, 2, '#9fe6ff');
        P(c, s * 7, -24 + (Math.sin(t * 5 + s) > 0 ? 0 : 1), 1, 2, '#bff6ff');
        for (var j = 0; j < 3; j++) {
          var dy = (t * 18 + j * 4 + (s > 0 ? 2 : 0)) % 11;
          var dx = s * (4 + j * 2 + dy * 0.25);
          P(c, dx, -24 + dy, 1, 2, j % 2 ? '#9fe6ff' : '#d8fbff');
        }
      }
      /* rising sparkles */
      for (k = 0; k < 6; k++) {
        var phs = (t * 0.65 + k * 0.17) % 1;
        var sx = Math.round(Math.sin(k * 2.1 + t * 1.3) * (5 + (k % 2) * 3));
        var sy = Math.round(-28 - phs * 14);
        if (phs < 0.86) {
          P(c, sx, sy, 1, 1, k % 3 === 0 ? '#ffe884' : (k % 2 ? '#ffffff' : '#8fe6ff'));
          if (k % 3 === 0) { P(c, sx - 1, sy, 1, 1, '#bff6ff'); P(c, sx + 1, sy, 1, 1, '#bff6ff'); }
        }
      }
    });
  }

  function drawShrineProp(ctx, ax, ay, t, done) {
    localDraw(ctx, ax, ay, function (c) {
      E(c, 0, -1, 14, 3, '#0d1324');
      P(c, -12, -5, 24, 5, '#20283e'); P(c, -12, -5, 24, 1, '#7080a4'); P(c, -10, -3, 20, 2, '#313c5a'); P(c, -8, -1, 16, 1, '#1a2236');
      /* altar block */
      P(c, -8, -20, 16, 15, '#1c263e'); P(c, -7, -19, 14, 13, '#3a4564'); P(c, -7, -19, 14, 1, '#8fa0c4');
      P(c, -7, -19, 2, 13, '#5f7094'); P(c, 5, -18, 2, 12, '#232d48');
      P(c, -4, -16, 8, 2, '#232c48');
      P(c, -4, -13, 1, 2, '#4fb6d6'); P(c, -1, -14, 2, 1, '#4fb6d6'); P(c, 3, -12, 1, 2, '#4fb6d6'); P(c, -2, -10, 4, 1, '#2a5a78');
      if (done) { P(c, -4, -13, 1, 2, '#ffd35a'); P(c, -1, -14, 2, 1, '#ffd35a'); P(c, 3, -12, 1, 2, '#ffd35a'); }
      /* bowl */
      P(c, -7, -24, 14, 4, '#1a2238'); P(c, -7, -24, 14, 1, '#a8b8d8'); P(c, -5, -26, 10, 2, '#6a7a9c'); P(c, -4, -26, 8, 1, '#c8d8f0');
      /* moss and vines */
      P(c, -9, -11, 2, 6, '#3d7d50'); P(c, -8, -14, 1, 3, '#4f9a5c'); P(c, 8, -7, 1, 4, '#3d7d50'); P(c, 6, -20, 2, 1, '#4f9a5c');
      if (done) {
        var gp = 0.5 + 0.5 * Math.sin(t * 2.2);
        D(c, 0, -30, 4, '#6a4312'); D(c, 0, -30, 3, gp > 0.4 ? '#ffd35a' : '#e8a83a'); D(c, 0, -30, 2, '#fff0a0');
        P(c, -1, -32, 2, 2, '#ffffff');
        for (var k = 0; k < 5; k++) {
          var ph = (t * 0.5 + k * 0.2) % 1;
          var px = Math.round(Math.cos(k * 2.4 + t * 0.8) * (7 + k % 2 * 3));
          var py = Math.round(-30 - ph * 12);
          if (ph < 0.8) P(c, px, py, 1, 1, k % 2 ? '#ffe884' : '#fff6c4');
        }
      } else {
        var pulse = 0.5 + 0.5 * Math.sin(t * 3.1);
        D(c, 0, -31, 5, '#1c1546'); D(c, 0, -31, 4, pulse > 0.5 ? '#6a4ac0' : '#4a3496');
        D(c, 0, -31, 2, '#7fe6ff'); P(c, -1, -33, 2, 2, '#ffffff'); P(c, 0, -35, 1, 1, '#bff6ff');
        for (var k2 = 0; k2 < 5; k2++) {
          var a = t * 1.3 + k2 * Math.PI * 2 / 5;
          var ox = Math.round(Math.cos(a) * 10), oy = Math.round(-31 + Math.sin(a) * 5);
          P(c, ox, oy, 1, 1, k2 % 2 ? '#b49cf4' : '#7fe6ff');
        }
      }
    });
  }

  function drawPetProp(ctx, ax, ay, t) {
    localDraw(ctx, ax, ay, function (c) {
      E(c, 0, -1, 7, 2, '#a67c4e');
      var wag = Math.round(Math.sin(t * 5) * 2);
      P(c, 5, -8 - wag, 1, 2, '#d89a54'); P(c, 6, -8 - wag, 1, 1, '#f0c080'); P(c, 7, -7 - wag, 1, 1, '#e8b06a');
      /* body */
      P(c, -5, -9, 10, 8, '#4a2e1a'); P(c, -4, -8, 8, 6, '#f4e2b8');
      P(c, -2, -7, 3, 3, '#e8b06a'); P(c, 1, -6, 2, 2, '#d89a54');
      P(c, -4, -3, 3, 3, '#4a2e1a'); P(c, -3, -3, 2, 2, '#f8e8c0'); P(c, 1, -3, 3, 3, '#4a2e1a'); P(c, 2, -3, 2, 2, '#f8e8c0');
      /* head */
      P(c, -4, -14, 8, 7, '#4a2e1a'); P(c, -3, -13, 6, 5, '#f8e8c0');
      P(c, -5, -16, 2, 4, '#4a2e1a'); P(c, -4, -16, 1, 3, '#e8b06a'); P(c, 3, -16, 2, 4, '#4a2e1a'); P(c, 3, -16, 1, 3, '#e8b06a');
      P(c, -2, -12, 1, 2, '#2a1a10'); P(c, 1, -12, 1, 2, '#2a1a10'); P(c, -2, -12, 1, 1, '#ffffff');
      P(c, 0, -10, 1, 1, '#e07a8a'); P(c, -1, -9, 3, 1, '#c8a078');
      /* collar */
      P(c, -3, -8, 6, 1, '#d8343e'); P(c, 0, -7, 1, 1, '#ffd35a');
      /* floating sign */
      var bob = Math.round(Math.sin(t * 3.2) * 1.6);
      P(c, -1, -22 + bob, 3, 1, '#14243e'); P(c, -2, -21 + bob, 5, 1, '#4fd6e6'); P(c, -1, -20 + bob, 3, 1, '#bff6ff'); P(c, 0, -23 + bob, 1, 1, '#ffffff');
      var beat = 0.5 + 0.5 * Math.sin(t * 5.5);
      if (beat > 0.6) { P(c, 4, -18 + bob, 1, 1, '#ffd35a'); P(c, 3, -19 + bob, 1, 1, '#ffe884'); P(c, 5, -19 + bob, 1, 1, '#ffe884'); }
    });
  }

  function drawOfferingProp(ctx, ax, ay, t) {
    localDraw(ctx, ax, ay, function (c) {
      E(c, 0, -1, 7, 2, '#10231a');
      P(c, -6, -6, 12, 6, '#1c2e20'); P(c, -5, -6, 10, 4, '#55617a'); P(c, -4, -6, 8, 1, '#8a9ab4');
      P(c, -6, -2, 12, 2, '#3d7d50'); P(c, -5, -4, 3, 2, '#4f9a5c'); P(c, 2, -5, 2, 1, '#4f9a5c');
      /* little rune plinth */
      P(c, -2, -9, 4, 3, '#2a3a58'); P(c, -1, -9, 2, 1, '#6fe0f0');
      /* floating blossom above the plinth, well clear of the leader sprite */
      var pulse = 0.5 + 0.5 * Math.sin(t * 3.6);
      var bob = Math.round(Math.sin(t * 2.4) * 1.3);
      /* light column connecting blossom to plinth */
      P(c, 0, -22 + bob, 1, 7, '#2a7c98');
      P(c, -1, -20 + bob, 1, 2, '#4fb6d4'); P(c, 1, -18 + bob, 1, 2, '#4fb6d4');
      P(c, 0, -15 + bob, 1, 3, '#7fe6ff');
      /* blossom */
      D(c, 0, -24 + bob, 5, '#0e2f4a'); D(c, 0, -24 + bob, 4, '#1c6a92');
      D(c, 0, -24 + bob, 3, pulse > 0.45 ? '#4fd6e6' : '#3fb6d4');
      D(c, 0, -24 + bob, 2, pulse > 0.45 ? '#d8fbff' : '#9fe6f4');
      P(c, -1, -26 + bob, 2, 2, '#ffffff');
      P(c, -4, -24 + bob, 1, 2, '#bff6ff'); P(c, 3, -24 + bob, 1, 2, '#bff6ff');
      for (var k = 0; k < 5; k++) {
        var a = t * 1.2 + k * Math.PI * 2 / 5;
        P(c, Math.round(Math.cos(a) * 8), Math.round(-24 + bob + Math.sin(a) * 4), 1, 1, k % 2 ? '#bff6ff' : '#fff6c4');
      }
      if (pulse > 0.7) P(c, 5, -29 + bob, 1, 1, '#ffffff');
    });
  }

  /* ------------------------------------------------------------------ *
   *  Exits, gates and crystal
   * ------------------------------------------------------------------ */
  function paintExitSouthFloor(c, theme, t) {
    P(c, -8, -17, 16, 19, '#080c18');
    P(c, -10, -17, 2, 19, '#26324e'); P(c, -10, -17, 1, 18, '#7f92ba');
    P(c, 8, -17, 2, 19, '#18213a'); P(c, 8, -17, 2, 1, '#7f92ba'); P(c, 9, -16, 1, 18, '#3a4a70');
    var treads = ['#b8c4da', '#8e9db8', '#647492', '#3f4f6e'];
    var risers = ['#5a6a88', '#445474', '#2e3c5c', '#1a2540'];
    for (var i = 0; i < 4; i++) {
      var y = -14 + i * 3;
      P(c, -7, y, 14, 2, treads[i]); P(c, -7, y + 2, 14, 1, risers[i]);
      P(c, -6, y, 2, 2, i === 0 ? '#f4f8ff' : '#d8e4f6');
    }
    P(c, -7, -2, 14, 3, '#080c18');
    var fl = Math.sin(t * 7) > 0;
    P(c, -8, -16, 1, 1, fl ? '#ffe884' : '#ffb04a'); P(c, 7, -16, 1, 1, fl ? '#ffb04a' : '#ffe884');
    if (theme === 'f5') {
      P(c, -10, -17, 2, 2, '#ffd35a'); P(c, 8, -17, 2, 2, '#8fe6ff');
    }
    drawArrow(c, 0, -7 + Math.round(Math.sin(t * 4) * 1.4), 'down', '#ffd35a', '#fff6c4');
  }

  function paintExitSouthWild(c, t) {
    /* timber posts and a bounding arrow on the trail south */
    P(c, -10, -11, 2, 13, '#241812'); P(c, -10, -11, 1, 12, '#7a5232');
    P(c, 8, -11, 2, 13, '#241812'); P(c, 8, -11, 1, 12, '#7a5232');
    P(c, -12, -14, 6, 4, '#2a1a12'); P(c, -11, -14, 4, 2, '#b98246');
    P(c, 6, -14, 6, 4, '#1a120e'); P(c, 7, -14, 4, 2, '#a2683d');
    P(c, -4, 0, 8, 1, '#8a6540');
    drawArrow(c, 0, -8 + Math.round(Math.sin(t * 4) * 1.5), 'down', '#ffd35a', '#fff6c4');
  }

  function paintTowerDoorWild(c, t) {
    /* tower entrance at the top of the wild map: anchor is tile centre, baseline y=14 */
    P(c, -15, -8, 30, 10, '#161e34'); P(c, -15, -8, 30, 1, '#46567c'); P(c, -15, -7, 30, 1, '#2a3654');
    P(c, -13, -30, 26, 23, '#232b44'); P(c, -13, -30, 26, 1, '#5c6e96'); P(c, -13, -30, 2, 23, '#34415f');
    P(c, 11, -29, 2, 22, '#141a2e'); P(c, -13, -22, 26, 1, '#1a2238'); P(c, -13, -14, 26, 1, '#1a2238');
    /* archway */
    P(c, -8, -25, 16, 23, '#070b18'); P(c, -6, -28, 12, 3, '#070b18');
    P(c, -9, -26, 2, 3, '#070b18'); P(c, 7, -26, 2, 3, '#070b18');
    P(c, -9, -24, 1, 3, '#3a4a70'); P(c, 8, -24, 1, 3, '#3a4a70');
    /* receding stairway inside */
    P(c, -7, -5, 14, 4, '#2a4a6c'); P(c, -6, -5, 12, 1, '#6fa6c8');
    P(c, -5, -9, 10, 4, '#1c3a5c'); P(c, -5, -9, 10, 1, '#4f86a8');
    P(c, -4, -13, 8, 4, '#132c48'); P(c, -4, -13, 8, 1, '#356a8c');
    P(c, -3, -17, 6, 4, '#0c2038'); P(c, -3, -17, 6, 1, '#245070');
    P(c, -2, -21, 4, 4, '#08182c'); P(c, -2, -21, 4, 1, '#173c58');
    P(c, -3, -2, 6, 1, '#6fd6e6'); P(c, -2, -6, 4, 1, '#4fa6c8');
    drawArrow(c, 0, -10 + Math.round(Math.sin(t * 4) * 1.4), 'up', '#7fe6ff', '#ffffff');
    /* lanterns and vines */
    var fl = Math.sin(t * 6.5) > 0;
    P(c, -11, -15, 2, 5, '#2a2a48'); P(c, -11, -18, 2, 3, fl ? '#ffe884' : '#ffb04a'); P(c, -12, -17, 4, 1, '#3a3a5a');
    P(c, 9, -15, 2, 5, '#2a2a48'); P(c, 9, -18, 2, 3, fl ? '#ffb04a' : '#ffe884'); P(c, 8, -17, 4, 1, '#3a3a5a');
    P(c, -14, -26, 2, 7, '#3d7d50'); P(c, -13, -28, 2, 2, '#4f9a5c'); P(c, 12, -22, 2, 6, '#3d7d50'); P(c, 11, -24, 2, 2, '#4f9a5c');
    P(c, -11, -29, 4, 1, '#4f9a5c'); P(c, 8, -29, 3, 1, '#3d7d50');
  }

  function paintExitNorthFloor(c, theme, t) {
    P(c, -9, -17, 18, 19, '#070b16');
    P(c, -11, -17, 2, 19, '#26324e'); P(c, -11, -17, 1, 18, '#7f92ba');
    P(c, 9, -17, 2, 19, '#18213a'); P(c, 9, -17, 2, 1, '#7f92ba'); P(c, 10, -16, 1, 18, '#3a4a70');
    P(c, -9, -16, 18, 17, '#060a14');
    var treads = ['#34445f', '#4d6082', '#6f84a8', '#9ab2d2'];
    var risers = ['#1a2438', '#27344e', '#3a4a68', '#4f6488'];
    for (var i = 0; i < 4; i++) {
      var y = -2 - i * 4;
      P(c, -8, y, 16, 3, treads[i]); P(c, -8, y + 3, 16, 1, risers[i]);
      P(c, -7, y, 2, 2, i === 3 ? '#f4f8ff' : '#c8d8ee');
    }
    var gl = 0.5 + 0.5 * Math.sin(t * 3);
    P(c, -3, -16, 6, 2, gl > 0.5 ? '#c8ecff' : '#7fb4e0'); P(c, -1, -16, 2, 1, '#ffffff');
    P(c, -9, -14, 1, 2, '#ffd35a'); P(c, 8, -14, 1, 2, '#ffb04a');
    if (theme === 'f5') { P(c, -10, -17, 2, 2, '#ffd35a'); P(c, 8, -17, 2, 2, '#8fe6ff'); }
    drawArrow(c, 0, -7 + Math.round(Math.sin(t * 4) * 1.4), 'up', '#7fe6ff', '#ffffff');
  }

  function paintLockedNorth(c, theme, t) {
    P(c, -9, -17, 18, 19, '#080c18');
    P(c, -11, -17, 2, 19, '#1c263e'); P(c, -11, -17, 1, 18, '#56688c');
    P(c, 9, -17, 2, 19, '#131b30'); P(c, 9, -17, 2, 1, '#3d4e70');
    P(c, -8, -16, 16, 17, '#1a233c');
    P(c, -7, -15, 14, 16, '#27324e'); P(c, -6, -14, 12, 14, '#333f5e');
    P(c, -6, -14, 12, 1, '#6d80a8'); P(c, -6, -13, 2, 13, '#4d5e82'); P(c, 4, -13, 2, 13, '#1e2840');
    for (var x = -5; x <= 4; x += 3) {
      P(c, x, -14, 2, 14, '#0d1322'); P(c, x, -13, 1, 12, '#7a8fae');
    }
    P(c, -7, -7, 14, 2, '#0d1322'); P(c, -7, -7, 14, 1, '#8fa6c4');
    var col = theme === 'f2' ? '#5fd6e6' : '#ffb04a';
    var hi = theme === 'f2' ? '#d8fbff' : '#fff0b0';
    var pulse = 0.5 + 0.5 * Math.sin(t * 4);
    P(c, -2, -10, 4, 1, col); P(c, -3, -9, 6, 2, col); P(c, -2, -7, 4, 1, col);
    P(c, -1, -9, 2, 2, pulse > 0.4 ? hi : '#1a2440');
    /* chain motif */
    P(c, -5, -12, 1, 2, '#8fa6c4'); P(c, -3, -11, 1, 2, '#8fa6c4'); P(c, 2, -11, 1, 2, '#8fa6c4'); P(c, 4, -12, 1, 2, '#8fa6c4');
    /* locked signal above */
    var bob = Math.round(Math.sin(t * 4) * 1.5);
    P(c, -1, -22 + bob, 3, 3, '#5a1c22'); P(c, -2, -21 + bob, 5, 1, '#ff7a5a'); P(c, 0, -23 + bob, 1, 1, '#ffd35a');
  }

  function drawGateCellAt(ctx, map, tx, ty, sx, sy, t, open, theme) {
    var chL = tx > 0 ? map.rows[ty].charAt(tx - 1) : '';
    var chR = tx < map.w - 1 ? map.rows[ty].charAt(tx + 1) : '';
    var leftmost = chL !== 'G', rightmost = chR !== 'G';
    var frameD = theme === 'f2' ? '#16283e' : '#2a1c16';
    var frameM = theme === 'f2' ? '#3f5f80' : '#6a4c34';
    var frameL = theme === 'f2' ? '#8fb8d4' : '#b98a5e';
    if (open) {
      /* raised portcullis and glowing posts */
      if (leftmost) {
        P(ctx, sx, sy, 3, 16, frameD); P(ctx, sx + 1, sy, 2, 16, frameM); P(ctx, sx + 1, sy, 1, 15, frameL);
        P(ctx, sx - 1, sy - 3, 5, 4, frameD); P(ctx, sx, sy - 3, 3, 3, frameM); P(ctx, sx, sy - 4, 3, 1, '#9fe6ff');
      }
      if (rightmost) {
        P(ctx, sx + 13, sy, 3, 16, frameD); P(ctx, sx + 13, sy, 2, 16, frameM); P(ctx, sx + 14, sy, 1, 15, frameL);
        P(ctx, sx + 12, sy - 3, 5, 4, frameD); P(ctx, sx + 13, sy - 3, 3, 3, frameM); P(ctx, sx + 13, sy - 4, 3, 1, '#9fe6ff');
      }
      /* retracted bar tips at the top and threshold strip */
      for (var x = 3; x < 16; x += 4) {
        P(ctx, sx + x, sy, 2, 3, '#0d1322'); P(ctx, sx + x, sy, 1, 2, '#7a90ac');
      }
      P(ctx, sx, sy + 13, 16, 2, frameD); P(ctx, sx, sy + 13, 16, 1, frameL);
      return;
    }
    /* closed gate: heavy bars with spikes */
    for (var x2 = 2; x2 < 16; x2 += 4) {
      P(ctx, sx + x2, sy, 2, 16, '#0d1322'); P(ctx, sx + x2, sy + 1, 1, 15, '#607692');
      P(ctx, sx + x2, sy + 15, 1, 1, '#a8c0da');
    }
    P(ctx, sx, sy + 3, 16, 2, '#0d1322'); P(ctx, sx, sy + 3, 16, 1, '#8fa8c4');
    P(ctx, sx, sy + 11, 16, 2, '#0d1322'); P(ctx, sx, sy + 11, 16, 1, '#7a94b0');
    if (leftmost) { P(ctx, sx - 1, sy - 2, 4, 18, frameD); P(ctx, sx, sy - 2, 2, 18, frameM); P(ctx, sx, sy - 3, 3, 2, frameL); }
    if (rightmost) { P(ctx, sx + 13, sy - 2, 4, 18, frameD); P(ctx, sx + 14, sy - 2, 2, 18, frameM); P(ctx, sx + 13, sy - 3, 3, 2, frameL); }
    if (!leftmost && !rightmost) {
      var col = theme === 'f2' ? '#5fd6e6' : '#ffb04a';
      var colD = theme === 'f2' ? '#164a66' : '#7a3418';
      var pulse = 0.5 + 0.5 * Math.sin(t * 4);
      P(ctx, sx + 7, sy + 5, 2, 1, colD); P(ctx, sx + 5, sy + 6, 6, 1, colD); P(ctx, sx + 4, sy + 7, 8, 2, colD);
      P(ctx, sx + 5, sy + 9, 6, 1, colD); P(ctx, sx + 7, sy + 10, 2, 1, colD);
      P(ctx, sx + 7, sy + 6, 2, 1, col); P(ctx, sx + 6, sy + 7, 4, 2, col); P(ctx, sx + 7, sy + 9, 2, 1, col);
      P(ctx, sx + 7, sy + 7, 2, 2, pulse > 0.45 ? '#ffffff' : (theme === 'f2' ? '#bff6ff' : '#fff0b0'));
    }
  }

  function drawCrystalMap(ctx, ax, ay, state, t) {
    localDraw(ctx, ax, ay, function (c) {
      var dormant = { o: '#0c1130', d: '#222a68', m: '#34409a', l: '#4c5ec0', h: '#9aa8f4' };
      var ready = { o: '#08324a', d: '#1a6a9a', m: '#2fa6c8', l: '#6fe0ee', h: '#e0ffff' };
      var gold = { o: '#5a3a10', d: '#c88a2c', m: '#ffd35a', l: '#fff0a0', h: '#ffffff' };
      var rose = { o: '#2c1240', d: '#7a3a9a', m: '#c85cd6', l: '#f0a8f4', h: '#fff0ff' };
      var pal = state === 2 ? gold : (state === 1 ? ready : dormant);
      /* pedestal */
      E(c, 0, -1, 14, 3, '#070b18');
      P(c, -13, -5, 26, 5, '#0c1228'); P(c, -12, -5, 24, 1, pal.l);
      P(c, -11, -4, 22, 3, '#1a2244'); P(c, -9, -3, 18, 1, '#2f3a6a');
      P(c, -8, -8, 16, 4, '#141a36'); P(c, -7, -8, 14, 1, '#46548c'); P(c, -5, -7, 4, 2, pal.m); P(c, 2, -7, 4, 2, pal.d);
      P(c, -4, -10, 8, 3, '#1b2344'); P(c, -4, -10, 8, 1, pal.l);
      /* restored: tall golden beam before the crystal */
      if (state === 2) {
        for (var yy = -40; yy >= -420; yy--) {
          var f = Math.min(1, (-yy - 40) / 340);
          var outer = 4 + Math.round(f * 10);
          var sway = Math.round(Math.sin(t * 2.4 + yy * 0.05) * 2.2 * f);
          P(c, -outer + sway, yy, outer * 2, 1, '#c8822a');
          P(c, -outer + 2 + sway, yy, outer * 2 - 4, 1, '#ffd35a');
          if (outer > 4) P(c, -outer + 4 + sway, yy, Math.max(1, outer * 2 - 8), 1, '#fff6c4');
          if (((yy + Math.floor(t * 18)) % 11) === 0) P(c, sway + Math.round(Math.sin(yy * 0.2 + t * 3) * outer * 0.6), yy, 2, 1, '#ffffff');
        }
      }
      /* aura dither rings */
      for (var k = 0; k < 14; k++) {
        if ((k + Math.floor(t * 3)) % 3 !== 0) continue;
        var a = k / 14 * Math.PI * 2;
        var rad = state === 2 ? 17 : (state === 1 ? 15 : 12);
        var px = Math.round(Math.cos(a) * rad), py = Math.round(-24 + Math.sin(a) * rad * 0.6);
        P(c, px, py, 2, 1, state === 2 ? '#ffe08a' : (state === 1 ? '#7fe6ff' : '#4c4aa8'));
      }
      /* side crystals */
      crystalShape(c, -8, -22, 16, 4, state === 2 ? gold : (state === 1 ? ready : rose));
      crystalShape(c, 8, -25, 18, 4, state === 2 ? gold : ready);
      /* main crystal */
      crystalShape(c, 0, -41, 32, 8, pal);
      /* inner highlight */
      P(c, -2, -34, 2, 9, pal.h); P(c, -1, -37, 1, 3, '#ffffff');
      /* seal, motes or sparkles */
      if (state === 0) {
        for (k = 0; k < 4; k++) {
          var sa = t * 0.7 + k * Math.PI / 2;
          var sx2 = Math.round(Math.cos(sa) * 14), sy2 = Math.round(-24 + Math.sin(sa) * 6);
          P(c, sx2 - 1, sy2, 3, 1, '#6a5ac8'); P(c, sx2, sy2 - 1, 1, 3, '#6a5ac8'); P(c, sx2, sy2, 1, 1, '#c8b8ff');
        }
        P(c, -5, -27, 1, 1, '#8a7ae0'); P(c, 5, -19, 1, 1, '#8a7ae0');
      } else if (state === 1) {
        for (k = 0; k < 6; k++) {
          var oa = t * 1.3 + k * Math.PI / 3;
          var ox = Math.round(Math.cos(oa) * (13 + (k % 2) * 4)), oy = Math.round(-26 + Math.sin(oa) * 11);
          P(c, ox, oy, 1, 1, k % 2 ? '#ffffff' : '#7fe6ff');
          if (k % 3 === 0) P(c, ox, oy, 2, 1, '#bff6ff');
        }
        P(c, 0, -44, 2, 2, '#ffffff'); P(c, -4, -36, 1, 1, '#d8fbff');
      } else {
        for (k = 0; k < 8; k++) {
          var gph = (t * 0.55 + k * 0.137) % 1;
          var gx = Math.round(Math.sin(k * 2.3 + t * 0.7) * (9 + k % 4 * 3));
          var gy = Math.round(-28 - gph * 24);
          P(c, gx, gy, 1, 1, k % 3 === 0 ? '#ffffff' : '#ffe884');
          if (k % 4 === 0) P(c, gx - 1, gy, 1, 1, '#ffd35a');
        }
        P(c, -6, -36, 1, 1, '#ffffff'); P(c, 5, -40, 1, 1, '#fff6c4');
      }
    });
  }

  /* ------------------------------------------------------------------ *
   *  Enemy field markers (mini sprites + boss FoeArt)
   * ------------------------------------------------------------------ */
  function paintSlimeFoe(c, o, d, m, l, h, t, phase) {
    D(c, 0, -5, 7, o); E(c, 0, -5, 6, 5, d); E(c, 0, -6, 5, 4, m);
    E(c, -2, -8, 3, 2, l); P(c, -5, -4, 2, 1, h?l:d);
    P(c, -3, -5, 2, 2, '#ffffff'); P(c, 1, -5, 2, 2, '#ffffff');
    P(c, -3, -4, 1, 2, '#16301f'); P(c, 1, -4, 1, 2, '#16301f');
    P(c, -1, -2, 2, 1, o);
    P(c, -5, -2, 2, 1, l); P(c, 4, -3, 2, 1, m);
    if (Math.sin(t * 5 + phase) > 0.5) P(c, 3, -8, 1, 1, h);
  }

  function paintMiniFoe(c, id, t, phase) {
    var k, a, px, py;
    switch (id) {
      case 'slime':
        paintSlimeFoe(c, '#12331f', '#2e9a4e', '#4fd46a', '#a8f08a', '#d8ffc0', t, phase);
        return;
      case 'blue':
        paintSlimeFoe(c, '#0c2848', '#226fb8', '#3fa8e8', '#9fe6ff', '#e0f8ff', t, phase);
        return;
      case 'rat':
        P(c, -8, -4, 2, 1, '#e0a8b0'); P(c, -9, -3, 1, 2, '#e0a8b0'); P(c, -8, -2, 1, 1, '#c88a98');
        E(c, 0, -5, 7, 4, '#141a28'); E(c, 0, -5, 6, 3, '#6b7488'); E(c, -1, -6, 4, 2, '#8d97ac');
        P(c, 3, -9, 5, 6, '#141a28'); P(c, 4, -8, 4, 4, '#7a8499'); P(c, 5, -6, 2, 2, '#c8d0de');
        P(c, 4, -11, 2, 3, '#141a28'); P(c, 4, -10, 1, 2, '#e0a8b0');
        P(c, 6, -8, 1, 1, '#ff5a4a'); P(c, 4, -5, 1, 1, '#f4f0e2'); P(c, 6, -5, 1, 1, '#1a1420');
        P(c, -4, -2, 2, 2, '#4a5266'); P(c, 2, -2, 2, 2, '#4a5266');
        return;
      case 'bat':
        var flap = Math.round(Math.sin(t * 8 + phase) * 1.4);
        P(c, -10, -10 + flap, 7, 1, '#1c1230'); P(c, -10, -9 + flap, 5, 2, '#5a2f8a'); P(c, -8, -7 + flap, 4, 2, '#3a1f5e');
        P(c, 3, -10 + flap, 7, 1, '#1c1230'); P(c, 5, -9 + flap, 5, 2, '#5a2f8a'); P(c, 4, -7 + flap, 4, 2, '#3a1f5e');
        E(c, 0, -8, 3, 4, '#1c1230'); E(c, 0, -8, 2, 3, '#5a3a8a');
        P(c, -3, -13, 1, 3, '#1c1230'); P(c, 2, -13, 1, 3, '#1c1230'); P(c, -3, -12, 1, 1, '#8f5cc8'); P(c, 2, -12, 1, 1, '#8f5cc8');
        P(c, -2, -8, 1, 1, '#ffe36e'); P(c, 1, -8, 1, 1, '#ffe36e'); P(c, -1, -5, 1, 1, '#ffffff'); P(c, 0, -5, 1, 1, '#ffffff');
        return;
      case 'thorn':
        for (k = 0; k < 9; k++) {
          a = k * Math.PI * 2 / 9 + 0.3;
          px = Math.round(Math.cos(a) * 8); py = Math.round(-6 + Math.sin(a) * 7);
          P(c, px, py, 1, 2, '#b83a6a'); P(c, px, py, 1, 1, '#ff9ac0');
        }
        D(c, 0, -6, 7, '#14280f'); D(c, 0, -6, 6, '#3f7a3a'); D(c, -2, -8, 4, '#6aaa4c'); D(c, 0, -9, 2, '#9ad67a');
        P(c, -3, -7, 2, 2, '#ffe36e'); P(c, 1, -7, 2, 2, '#ffe36e');
        P(c, -3, -6, 1, 1, '#14280f'); P(c, 1, -6, 1, 1, '#14280f'); P(c, -1, -3, 2, 1, '#1f3a1a');
        P(c, -4, -2, 2, 2, '#3f7a3a'); P(c, 2, -2, 2, 2, '#3f7a3a');
        return;
      case 'bear':
        E(c, 0, -9, 9, 7, '#1c120c'); E(c, 0, -9, 8, 6, '#6a4226'); E(c, 0, -7, 5, 4, '#9a6a3c');
        P(c, -8, -5, 4, 4, '#1c120c'); P(c, -7, -5, 3, 3, '#6a4226'); P(c, 4, -5, 4, 4, '#1c120c'); P(c, 4, -5, 3, 3, '#6a4226');
        P(c, -7, -3, 2, 1, '#f0e2c4'); P(c, 5, -3, 2, 1, '#f0e2c4');
        D(c, -6, -18, 2, '#1c120c'); D(c, 6, -18, 2, '#1c120c'); D(c, -6, -18, 1, '#9a6a3c'); D(c, 6, -18, 1, '#9a6a3c');
        E(c, 0, -16, 6, 5, '#1c120c'); E(c, 0, -16, 5, 4, '#7a4c2c'); E(c, 0, -14, 3, 2, '#c89a5c');
        P(c, -1, -15, 2, 1, '#1c1210'); P(c, -3, -17, 1, 1, '#ffd35a'); P(c, 2, -17, 1, 1, '#ffd35a');
        P(c, 0, -13, 1, 2, '#5a341c');
        return;
      case 'crab':
        P(c, -3, -14, 1, 4, '#c84020'); P(c, 2, -14, 1, 4, '#c84020');
        P(c, -3, -15, 1, 1, '#ffffff'); P(c, 2, -15, 1, 1, '#ffffff'); P(c, -3, -14, 1, 1, '#1a1420'); P(c, 2, -14, 1, 1, '#1a1420');
        E(c, 0, -7, 8, 5, '#3a0e12'); E(c, 0, -7, 7, 4, '#d8502a'); E(c, -2, -9, 4, 2, '#ff8a4a');
        P(c, -2, -8, 2, 1, '#1a1420'); P(c, 1, -8, 2, 1, '#1a1420'); P(c, -1, -5, 2, 1, '#7a1e1a');
        var claw = Math.round(Math.sin(t * 5 + phase) * 1);
        P(c, -10, -10 + claw, 4, 3, '#3a0e12'); P(c, -10, -10 + claw, 3, 2, '#e8632e'); P(c, -12, -8 + claw, 2, 2, '#3a0e12'); P(c, -11, -8 + claw, 2, 1, '#ff9a52');
        P(c, 7, -10 - claw, 4, 3, '#3a0e12'); P(c, 7, -10 - claw, 3, 2, '#e8632e'); P(c, 10, -8 - claw, 2, 2, '#3a0e12'); P(c, 9, -8 - claw, 2, 1, '#ff9a52');
        P(c, -6, -2, 2, 2, '#a83220'); P(c, 4, -2, 2, 2, '#a83220'); P(c, -2, -2, 2, 1, '#a83220'); P(c, 1, -2, 2, 1, '#a83220');
        return;
      case 'spirit':
        P(c, 0, -17, 1, 4, '#0f3a4a'); P(c, -2, -14, 4, 3, '#0f3a4a');
        E(c, 0, -9, 7, 6, '#0f3a4a'); E(c, 0, -9, 6, 5, '#2fa6c8'); E(c, -2, -11, 4, 3, '#4fd6e6'); E(c, -3, -12, 2, 2, '#9ff0f4');
        P(c, -3, -9, 1, 2, '#082030'); P(c, 2, -9, 1, 2, '#082030'); P(c, -3, -9, 1, 1, '#bff6ff'); P(c, 2, -9, 1, 1, '#bff6ff');
        for (k = -5; k <= 5; k += 2) {
          var wy = -3 + (Math.sin(t * 5 + k + phase) > 0 ? 1 : 0);
          P(c, k, wy, 2, 2, k % 4 === 0 ? '#3fa8c4' : '#1f7a9a');
        }
        return;
      case 'scout':
        P(c, -8, -9, 3, 1, '#c8d4e4'); P(c, 5, -9, 3, 1, '#c8d4e4'); P(c, -1, -11, 2, 2, '#8a94aa');
        E(c, 0, -8, 5, 4, '#141a28'); E(c, 0, -8, 4, 3, '#8a94aa'); E(c, 0, -9, 3, 2, '#b8c2d4');
        P(c, -2, -9, 4, 2, '#173a4a'); P(c, -1, -8, 2, 1, '#7fe6ff'); P(c, 0, -8, 1, 1, '#e0ffff');
        P(c, 0, -14, 1, 4, '#5a6478'); P(c, -1, -15, 2, 1, '#ff6a55');
        P(c, -1, -4, 2, 1, Math.sin(t * 10 + phase) > 0 ? '#ffd35a' : '#ff8a3a');
        P(c, -5, -5, 2, 2, '#5a6478'); P(c, 3, -5, 2, 2, '#5a6478');
        return;
      case 'sentry':
        P(c, 6, -20, 1, 18, '#b8c2d4'); P(c, 5, -22, 3, 3, '#e0e8f4'); P(c, 6, -18, 1, 1, '#c89a3a');
        P(c, -5, -12, 10, 11, '#141a28'); P(c, -4, -11, 8, 9, '#5d6a82'); P(c, -4, -11, 8, 1, '#9fb0c8'); P(c, -4, -11, 2, 8, '#7f8ca6');
        P(c, -1, -8, 2, 3, '#ffd35a'); P(c, -2, -6, 4, 2, '#ffd35a');
        P(c, -4, -17, 8, 6, '#141a28'); P(c, -3, -17, 6, 4, '#6f7c96'); P(c, -2, -14, 5, 1, '#0c101a'); P(c, -1, -14, 1, 1, '#ff5a4a'); P(c, 1, -14, 1, 1, '#ffb04a');
        P(c, -9, -11, 4, 10, '#141a28'); P(c, -8, -10, 3, 8, '#7d8ca8'); P(c, -8, -10, 3, 1, '#c8d6ea'); P(c, -7, -7, 1, 4, '#e0b04a');
        P(c, -5, -2, 4, 2, '#2a3348'); P(c, 1, -2, 4, 2, '#2a3348');
        return;
      case 'wisp':
        var fl2 = Math.round(Math.sin(t * 5 + phase) * 1.2);
        P(c, 0, -17 + fl2, 2, 4, '#7a3fc0'); P(c, -1, -18 + fl2, 2, 2, '#c85cd6');
        D(c, 0, -9, 6, '#241040'); E(c, 0, -9, 5, 6, '#5a2f9a'); E(c, 0, -8, 4, 4, '#9a4fd0'); E(c, -1, -8, 2, 3, '#e0a0ff');
        P(c, -2, -9, 1, 2, '#1a0c2e'); P(c, 1, -9, 1, 2, '#1a0c2e'); P(c, -2, -9, 1, 1, '#ffffff'); P(c, 1, -9, 1, 1, '#ffffff');
        P(c, 0, -5, 2, 1, '#3a1a5e');
        for (k = 0; k < 3; k++) { a = t * 2 + k * 2.1 + phase; P(c, Math.round(Math.cos(a) * 8), Math.round(-9 + Math.sin(a) * 6), 1, 1, k % 2 ? '#ff9ae8' : '#c8a8ff'); }
        return;
      case 'drone':
        var bobd = Math.round(Math.sin(t * 4 + phase) * 1.2);
        P(c, -7, -13 + bobd, 14, 1, '#c8d4dc'); P(c, 0, -13 + bobd, 1, 3, '#8a94aa'); P(c, -5, -14 + bobd, 3, 1, '#eef4fb'); P(c, 3, -14 + bobd, 3, 1, '#eef4fb');
        E(c, 0, -8, 6, 5, '#0e1a22'); E(c, 0, -8, 5, 4, '#2f7a72'); E(c, -1, -9, 4, 2, '#5fc0aa'); E(c, 0, -8, 2, 2, '#0f2a30'); P(c, -1, -8, 2, 1, '#bfffe0');
        P(c, -8, -8, 2, 4, '#c8a05a'); P(c, 6, -8, 2, 4, '#c8a05a'); P(c, -8, -5, 2, 1, '#8ff4d0'); P(c, 6, -5, 2, 1, '#8ff4d0');
        P(c, -2, -3, 4, 1, '#5a6478'); P(c, -1, -2, 2, 1, Math.sin(t * 9) > 0 ? '#7fe6ff' : '#4fa6c8');
        P(c, -1, -15 + bobd, 2, 1, '#7fe6a0'); P(c, 0, -16 + bobd, 1, 3, '#7fe6a0');
        return;
      case 'crystal':
        var ip = { o: '#0a2a4a', d: '#1a6a9a', m: '#2fa6c8', l: '#6fe0ee', h: '#e0ffff' };
        crystalShape(c, -5, -11, 10, 3, ip); crystalShape(c, 5, -13, 12, 3, ip);
        crystalShape(c, 0, -21, 18, 6, ip);
        P(c, -2, -10, 1, 2, '#0f2a4a'); P(c, 1, -10, 1, 2, '#0f2a4a'); P(c, -3, -18, 1, 4, '#ffffff');
        for (k = 0; k < 2; k++) if (Math.sin(t * 4 + k * 2 + phase) > 0.3) P(c, k ? 5 : -6, k ? -16 : -14, 1, 1, '#ffffff');
        P(c, -6, -2, 3, 2, '#1a6a9a'); P(c, 3, -2, 3, 2, '#1a6a9a');
        return;
      case 'construct':
        P(c, -8, -17, 16, 16, '#10141f'); P(c, -7, -16, 14, 14, '#5a6478'); P(c, -7, -16, 14, 1, '#8f9cb4'); P(c, -7, -16, 2, 13, '#7f8ca4');
        P(c, -7, -9, 14, 1, '#3a445c'); P(c, -7, -12, 14, 1, '#3a445c');
        D(c, 0, -10, 3, '#0f2a3a'); D(c, 0, -10, 2, '#4fd6e6'); P(c, -1, -11, 1, 1, '#e0ffff');
        P(c, -4, -22, 8, 6, '#10141f'); P(c, -3, -21, 6, 4, '#6f7c96'); P(c, -3, -21, 6, 1, '#a8b8d0');
        P(c, -2, -19, 2, 1, '#ffe36e'); P(c, 1, -19, 1, 1, '#ffe36e');
        P(c, -11, -15, 4, 11, '#10141f'); P(c, -10, -14, 2, 9, '#49546c'); P(c, 7, -15, 4, 11, '#10141f'); P(c, 8, -14, 2, 9, '#49546c');
        P(c, -12, -6, 5, 5, '#10141f'); P(c, -11, -5, 3, 3, '#8f9cb4'); P(c, 7, -6, 5, 5, '#10141f'); P(c, 8, -5, 3, 3, '#8f9cb4');
        P(c, -6, -2, 5, 3, '#10141f'); P(c, -5, -2, 3, 2, '#3a445c'); P(c, 1, -2, 5, 3, '#10141f'); P(c, 2, -2, 3, 2, '#3a445c');
        P(c, -1, -17, 2, 1, '#e0b04a'); P(c, -6, -15, 1, 2, '#e0b04a'); P(c, 5, -15, 1, 2, '#e0b04a');
        return;
      case 'warden':
        paintWardenFoe(c, t, phase);
        return;
      case 'tidekeeper':
        paintTidekeeperFoe(c, t, phase);
        return;
      default:
        paintSlimeFoe(c, '#12331f', '#2e9a4e', '#4fd46a', '#a8f08a', '#d8ffc0', t, phase);
    }
  }

  function paintWardenFoe(c, t, phase) {
    var O = '#0d111e', S = '#4a5876', SM = '#323d56', SL = '#7d8eac', G = '#c89a3a', GL = '#ffe08a';
    P(c, -7, -9, 5, 9, O); P(c, -6, -8, 3, 7, SM); P(c, 2, -9, 5, 9, O); P(c, 3, -8, 3, 7, SM);
    P(c, -8, -2, 6, 3, O); P(c, -7, -2, 4, 2, S); P(c, 2, -2, 6, 3, O); P(c, 3, -2, 4, 2, S);
    P(c, -10, -25, 20, 14, O); P(c, -9, -24, 18, 12, '#3a2030'); P(c, -9, -24, 2, 11, '#5a3040');
    P(c, -8, -24, 16, 15, O); P(c, -7, -23, 14, 13, S); P(c, -7, -23, 14, 2, SL); P(c, -7, -16, 14, 6, SM); P(c, -7, -23, 2, 13, SL);
    P(c, 0, -21, 2, 4, GL); P(c, -2, -18, 4, 2, GL); P(c, -1, -16, 2, 3, GL); P(c, 1, -20, 1, 2, '#ffffff');
    P(c, -8, -11, 16, 2, G); P(c, -1, -11, 2, 2, GL);
    D(c, -9, -22, 5, O); D(c, -9, -22, 4, S); D(c, -10, -23, 2, SL);
    D(c, 9, -22, 5, O); D(c, 9, -22, 4, SM); D(c, 8, -23, 2, SL);
    P(c, -5, -34, 10, 10, O); P(c, -4, -33, 8, 8, S); P(c, -4, -33, 8, 2, SL); P(c, -1, -33, 2, 8, SL);
    P(c, -7, -37, 2, 5, O); P(c, -7, -36, 1, 4, SL); P(c, 5, -37, 2, 5, O); P(c, 6, -36, 1, 4, SL);
    P(c, -4, -28, 8, 2, '#0b0f1a'); P(c, -3, -28, 2, 1, '#ff6a3a'); P(c, 1, -28, 2, 1, '#ffd35a');
    P(c, -1, -25, 2, 1, SM);
    P(c, -16, -23, 8, 15, O); P(c, -15, -22, 6, 13, S); P(c, -15, -22, 6, 2, SL); P(c, -15, -22, 2, 12, SL);
    P(c, -13, -18, 2, 6, G); P(c, -15, -16, 6, 2, G); P(c, -13, -17, 2, 2, GL);
    P(c, 11, -30, 3, 22, O); P(c, 12, -29, 1, 20, '#c8d6ea'); P(c, 11, -30, 3, 2, '#f0f6ff');
    P(c, 9, -9, 7, 2, G); P(c, 12, -12, 1, 4, '#6a4a22'); P(c, 10, -7, 5, 2, G);
    var fl = Math.floor(t * 8 + phase) % 3;
    if (fl === 0) { P(c, -16, -29, 2, 1, '#ffe36e'); P(c, -14, -28, 2, 2, '#fff6c4'); P(c, -12, -26, 1, 1, '#ffd35a'); }
    if (fl === 1) { P(c, 15, -25, 2, 1, '#ffe36e'); P(c, 13, -24, 2, 2, '#fff6c4'); }
  }

  function paintTidekeeperFoe(c, t, phase) {
    var cO = '#07162c', cD = '#0f3558', cM = '#1c6488', cL = '#3fa8c4', cH = '#9ff0f8', cG = '#ffd35a';
    var k, px, py, a, ph;
    E(c, 0, -9, 12, 8, cO); E(c, 0, -9, 11, 7, cD); E(c, -2, -11, 8, 5, cM);
    for (k = -12; k <= 10; k += 4) {
      var wv = (Math.floor(t * 3 + phase) + k / 4) % 2;
      P(c, k, -2 + wv, 4, 2, cD); P(c, k + 1, -1 + wv, 2, 1, cM);
    }
    E(c, 0, -20, 9, 8, cO); E(c, 0, -20, 8, 7, cD); E(c, 0, -21, 6, 5, cM); E(c, -2, -23, 4, 3, cL);
    P(c, -8, -18, 2, 2, cG); P(c, 6, -19, 2, 2, cG); P(c, -1, -17, 2, 2, cH);
    E(c, -10, -25, 5, 4, cO); E(c, -10, -25, 4, 3, cM); E(c, -11, -27, 2, 2, cL);
    E(c, 10, -25, 5, 4, cO); E(c, 10, -25, 4, 3, cD); E(c, 11, -27, 2, 2, cM);
    E(c, 0, -31, 7, 7, cO); E(c, 0, -31, 6, 6, cD); E(c, 0, -32, 4, 4, cM); E(c, -1, -33, 2, 2, cL);
    P(c, -6, -38, 2, 5, cO); P(c, -6, -37, 1, 4, cG); P(c, -1, -40, 2, 6, cO); P(c, -1, -39, 1, 5, cH); P(c, 4, -38, 2, 5, cO); P(c, 4, -37, 1, 4, cG);
    P(c, -3, -32, 2, 2, '#07162c'); P(c, 1, -32, 2, 2, '#07162c'); P(c, -3, -32, 1, 1, '#bff6ff'); P(c, 1, -32, 1, 1, '#bff6ff');
    P(c, -13, -22, 3, 8, cO); P(c, -13, -21, 2, 6, cM); P(c, 10, -22, 3, 8, cO); P(c, 11, -21, 2, 6, cD);
    D(c, -14, -24, 3, cO); D(c, -14, -24, 2, '#4fd6e6'); P(c, -15, -25, 2, 1, '#e0ffff');
    D(c, 14, -24, 3, cO); D(c, 14, -24, 2, '#3fa8c4'); P(c, 13, -25, 2, 1, '#bff6ff');
    P(c, -17, -36, 2, 30, cO); P(c, -17, -36, 1, 28, cL);
    P(c, -20, -38, 2, 6, cO); P(c, -20, -37, 1, 5, cH); P(c, -15, -38, 2, 6, cO); P(c, -15, -37, 1, 5, cH);
    P(c, -18, -38, 4, 2, cH); P(c, -18, -36, 4, 2, cG);
    for (k = 0; k < 4; k++) {
      ph = (t * 0.6 + k * 0.25) % 1;
      a = k * 1.57 + t * 0.8;
      px = Math.round(Math.cos(a) * (14 + ph * 4));
      py = Math.round(-24 + Math.sin(a) * 10 - ph * 10);
      P(c, px, py, 1, 1, k % 2 ? '#8fe6ff' : '#ffffff');
    }
  }

  function drawAlertDiamond(c, x, y, col, hi) {
    var hw = [1, 2, 3, 4, 4, 4, 4, 4, 3, 2, 1];
    for (var i = 0; i < 11; i++) P(c, x - hw[i] - 1, y + i, hw[i] * 2 + 3, 1, '#160f1c');
    for (i = 0; i < 11; i++) P(c, x - hw[i], y + i, hw[i] * 2 + 1, 1, i < 2 ? hi : col);
    P(c, x - 1, y + 1, 2, 1, hi);
    P(c, x, y + 2, 1, 4, '#2a1420'); P(c, x, y + 7, 1, 1, '#2a1420');
  }

  function drawFightMarker(ctx, ev, ax, ay, t) {
    var foes = (ev.foes && ev.foes.length) ? ev.foes : ['slime'];
    var boss = !!ev.boss;
    var phase = hash(ev.x, ev.y, 5) * 6.283;
    var pulse = 0.5 + 0.5 * Math.sin(t * 3.4 + phase);
    var ringCol = boss ? (ev.id === 'warden' ? '#ffb04a' : '#5fd6e6') : (pulse > 0.5 ? '#d85a3a' : '#8a2e2e');
    E(ctx, ax, ay - 2, boss ? 17 : 11, boss ? 6 : 4, '#0c1122');
    for (var k = 0; k < 12; k++) {
      if ((k + Math.floor(t * 4)) % 3 === 0) continue;
      var a = k / 12 * Math.PI * 2 + t * 0.5;
      var px = Math.round(ax + Math.cos(a) * (boss ? 17 : 11));
      var py = Math.round(ay - 2 + Math.sin(a) * (boss ? 6 : 4));
      P(ctx, px, py, 2, 1, k % 2 ? ringCol : (boss ? '#fff0a0' : '#ffb45a'));
    }
    var usedBoss = false;
    if (boss && root.FoeArt && typeof root.FoeArt.draw === 'function') {
      try { root.FoeArt.draw(ctx, foes[0], ax, ay + 2, 'idle', t); usedBoss = true; } catch (err) { usedBoss = false; }
    }
    if (!usedBoss) {
      for (var i = foes.length - 1; i >= 1; i--) {
        var off = i === 1 ? -9 : 9;
        var bobc = Math.round(Math.sin(t * 3 + phase + i * 1.4) * 1.2);
        localDraw(ctx, ax + off, ay - 4 + bobc, (function (id, idx) {
          return function (c) { paintMiniFoe(c, id, t, phase + idx); };
        })(foes[i], i));
      }
      var bob = Math.round(Math.sin(t * 3 + phase) * 1.3);
      localDraw(ctx, ax, ay + bob, (function (id) {
        return function (c) { paintMiniFoe(c, id, t, phase); };
      })(foes[0]));
    }
    /* weakness hints for bosses: gold sparks for the Warden, spray for the Tidekeeper */
    if (boss) {
      var hint = ev.id === 'warden' ? ['#ffe36e', '#fff6c4'] : ['#7fe6ff', '#e0ffff'];
      var ph2 = Math.floor(t * 8) % 3;
      if (ph2 === 0) {
        P(ctx, Math.round(ax - 21), Math.round(ay - 31), 2, 1, hint[0]); P(ctx, Math.round(ax - 19), Math.round(ay - 29), 2, 2, hint[1]); P(ctx, Math.round(ax - 17), Math.round(ay - 27), 1, 1, hint[0]);
      } else if (ph2 === 1) {
        P(ctx, Math.round(ax + 17), Math.round(ay - 27), 2, 1, hint[0]); P(ctx, Math.round(ax + 15), Math.round(ay - 25), 2, 2, hint[1]);
      }
    }
    var bob2 = Math.round(Math.sin(t * 4.2 + phase) * 1.6);
    var dy = ay - (boss ? 50 : 27) - 10 + bob2;
    drawAlertDiamond(ctx, Math.round(ax), Math.round(dy), boss ? (ev.id === 'warden' ? '#ff8a3a' : '#5fd6e6') : '#ffd35a', '#fff8d0');
  }

  /* Fallback leader only used when Sanctuary.leader is unavailable. */
  function paintFallbackLeader(ctx, x, y, facing, step) {
    localDraw(ctx, x, y, function (c) {
      var anim = (step === 1 || step === true) ? 1 : (step === 2 ? 2 : 0);
      var O = '#10131f', R = '#d8343e', RL = '#ff6a55', RD = '#8f1f2e', S = '#eef4f7', SM = '#9fb2c8', G = '#ffd08a', SK = '#f2c9a0', HR = '#7a4526';
      /* cape */
      P(c, -7, -20, 14, 12, O); P(c, -6, -19, 12, 10, R); P(c, -6, -19, 2, 9, RL); P(c, 4, -18, 2, 9, RD);
      /* legs */
      P(c, -4, -9, 3, 8, O); P(c, 1, -9, 3, 8, O);
      P(c, -4, -9 + (anim === 1 ? -1 : 0), 3, 6, '#2f4f8c'); P(c, 1, -9 + (anim === 2 ? -1 : 0), 3, 6, '#2f4f8c');
      P(c, -5, -2, 4, 2, '#5c3a2c'); P(c, 1, -2, 4, 2, '#5c3a2c');
      /* torso */
      P(c, -6, -19, 12, 11, O); P(c, -5, -18, 10, 9, S); P(c, -5, -18, 2, 8, '#ffffff'); P(c, 3, -17, 2, 8, SM);
      P(c, -1, -16, 2, 5, '#ffd35a'); P(c, -5, -10, 10, 1, '#3a2a22'); P(c, -1, -10, 2, 1, G);
      /* arms */
      P(c, -8, -18, 3, 7, S); P(c, 5, -18, 3, 7, SM);
      /* head */
      P(c, -4, -26, 8, 7, O); P(c, -3, -25, 6, 5, SK); P(c, -3, -26, 6, 2, HR); P(c, -4, -25, 2, 3, HR); P(c, 2, -25, 2, 3, '#4d2b1c');
      if (facing === 'up') { P(c, -3, -25, 6, 4, HR); P(c, -2, -22, 4, 2, SK); }
      else if (facing === 'left') { P(c, -4, -24, 2, 2, O); P(c, -4, -21, 4, 1, HR); }
      else if (facing === 'right') { P(c, 2, -24, 2, 2, O); P(c, 0, -21, 4, 1, HR); }
      else { P(c, -2, -24, 1, 2, O); P(c, 1, -24, 1, 2, O); P(c, 0, -21, 1, 1, '#b9826a'); }
      P(c, -3, -21, 6, 1, R); P(c, -1, -21, 1, 1, G);
    });
  }

  /* ------------------------------------------------------------------ *
   *  Main draw
   * ------------------------------------------------------------------ */
  function drawWorld(ctx, g, x, y, facing, step, t) {
    if (!ctx || typeof ctx.fillRect !== 'function') return;
    g = g || {};
    var map = MAPS[g.map];
    if (typeof ctx.save === 'function') ctx.save();
    ctx.fillStyle = '#070b16'; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    if (!map) { if (typeof ctx.restore === 'function') ctx.restore(); return; }
    t = Number(t); if (!isFinite(t)) t = 0;
    x = Number(x); y = Number(y);
    if (!isFinite(x)) x = map.spawn.south.x;
    if (!isFinite(y)) y = map.spawn.south.y;
    var fdir = (facing === 'up' || facing === 'left' || facing === 'right') ? facing : 'down';

    var worldW = map.w * TS, worldH = map.h * TS;
    var footX = (x + 0.5) * TS, footY = (y + 0.5) * TS;
    var camX = Math.round(clamp(footX - VIEW_W / 2, 0, Math.max(0, worldW - VIEW_W)));
    var camY = Math.round(clamp(footY - 132, 0, Math.max(0, worldH - VIEW_H)));
    if (worldW < VIEW_W) camX = -Math.round((VIEW_W - worldW) / 2);
    if (worldH < VIEW_H) camY = -Math.round((VIEW_H - worldH) / 2);

    /* 1 — pre-rendered terrain */
    var base = getBaseCanvas(map, g);
    if (base) {
      ctx.drawImage(base, camX, camY, VIEW_W, VIEW_H, 0, 0, VIEW_W, VIEW_H);
    } else {
      var bx0 = Math.max(0, Math.floor(camX / TS)), bx1 = Math.min(map.w - 1, Math.floor((camX + VIEW_W - 1) / TS));
      var by0 = Math.max(0, Math.floor(camY / TS)), by1 = Math.min(map.h - 1, Math.floor((camY + VIEW_H - 1) / TS));
      for (var by = by0; by <= by1; by++) {
        for (var bx = bx0; bx <= bx1; bx++) {
          paintTile(ctx, map, bx, by, bx * TS - camX, by * TS - camY, g);
        }
      }
    }

    /* 2 — animated ground overlays + back ambient */
    drawAnimatedGround(ctx, map, camX, camY, t, g);
    drawAmbientBack(ctx, map, camX, camY, t, g);

    /* 3 — sorted objects (props, exits, encounters and the leader) */
    var objs = [];
    function addObj(yy, fn) { objs.push({ y: yy, fn: fn }); }
    function putBlit(yy, sx, sy, key, w, h, ox, oy, painter, param) {
      addObj(yy, function () { blitSprite(ctx, key, w, h, ox, oy, painter, param, sx, sy); });
    }
    function putLocal(yy, sx, sy, fn) {
      addObj(yy, function () { localDraw(ctx, sx, sy, function (c) { fn(c, t); }); });
    }

    var theme = map.theme;
    var gx0 = Math.floor(camX / TS) - 2, gx1 = Math.floor((camX + VIEW_W - 1) / TS) + 2;
    var gy0 = Math.floor(camY / TS) - 2, gy1 = Math.floor((camY + VIEW_H - 1) / TS) + 2;
    for (var ty = gy0; ty <= gy1; ty++) {
      if (ty < 0 || ty >= map.h) continue;
      var row = map.rows[ty];
      for (var tx = gx0; tx <= gx1; tx++) {
        if (tx < 0 || tx >= map.w) continue;
        var ch = row.charAt(tx);
        var ax = tx * TS + 8, ay = ty * TS + 14;
        var sx = ax - camX, sy = ay - camY;
        if (sx < -40 || sx > VIEW_W + 40 || sy < -48 || sy > VIEW_H + 52) continue;
        var hv = hash(tx, ty, 5);
        if (theme === 'wild') {
          if (ch === 'T') {
            var tv = Math.floor(hash(tx, ty, 2) * 3);
            putBlit(ay, sx, sy, 'tree_w' + tv, 28, 32, 14, 30, paintTree, { v: tv, f1: false });
          } else if (ch === 't') {
            var bv = Math.floor(hash(tx, ty, 3) * 3);
            putBlit(ay, sx, sy, 'bush_w' + bv, 16, 16, 8, 14, paintBush, { v: bv, f1: false });
          } else if (ch === 'R') {
            putBlit(ay, sx, sy, 'rock_w' + (tx % 2), 18, 16, 9, 14, paintBoulder, { v: tx % 2 });
          }
        } else if (theme === 'f1') {
          if (ch === 'T') {
            tv = Math.floor(hash(tx, ty, 2) * 3);
            putBlit(ay, sx, sy, 'tree_f1_' + tv, 28, 32, 14, 30, paintTree, { v: tv, f1: true });
          } else if (ch === 't') {
            bv = Math.floor(hash(tx, ty, 3) * 3);
            putBlit(ay, sx, sy, 'bush_f1_' + bv, 16, 16, 8, 14, paintBush, { v: bv, f1: true });
          } else if (ch === 'R') {
            putBlit(ay, sx, sy, 'rock_w' + (tx % 2), 18, 16, 9, 14, paintBoulder, { v: tx % 2 });
          } else if (ch === 'p') {
            putBlit(ay, sx + 1, sy - 12, 'col_f1_' + (tx % 2), 22, 36, 11, 30, paintColumn,
              { v: tx % 2, pal: { o: '#1f3338', d: '#3a5456', m: '#526e6c', l: '#7f9c94', h: '#b6cfc2', moss: '#4f9a5c' } });
          }
        } else if (theme === 'f2') {
          if (ch === 'p') {
            putBlit(ay, sx + 1, sy - 12, 'col_f2_' + (tx % 2), 22, 36, 11, 30, paintColumn,
              { v: tx % 2, pal: { o: '#102238', d: '#274560', m: '#3f6588', l: '#76a2c4', h: '#bfe6f4', rune: '#5fd6e6' } });
          }
        } else if (theme === 'f3') {
          if (ch === 'p') {
            putBlit(ay, sx + 1, sy - 12, 'col_f3_' + (tx % 2), 22, 36, 11, 30, paintColumn,
              { v: tx % 2, pal: { o: '#2a201c', d: '#4a3a30', m: '#6a5648', l: '#9a826c', h: '#d0bca0', gold: '#e0b04a' } });
          } else if (ch === 'b') {
            putBlit(ay, sx - 1, sy + 1, 'bunk_f3_' + (tx % 2), 24, 32, 12, 30, paintBunk, { v: tx % 2 });
          } else if (ch === 't') {
            putBlit(ay, sx + 1, sy + 1, 'rack_f3_' + (tx % 2), 26, 36, 13, 34, paintRack, { v: tx % 2 });
          } else if (ch === 'd') {
            putBlit(ay, sx, sy + 1, 'dummy_f3_' + (tx % 2), 24, 36, 12, 34, paintDummy, { v: tx % 2 });
          }
        } else if (theme === 'f4') {
          if (ch === 'p') {
            putBlit(ay, sx, sy + 1, 'coil_f4_' + (tx % 2), 22, 38, 11, 36, paintCoil, { v: tx % 2 });
          } else if (ch === 'v') {
            putBlit(ay, sx, sy + 3, 'vat_f4_' + (tx % 2), 26, 42, 13, 40, paintVat, { v: tx % 2 });
          } else if (ch === 'x') {
            var leftX = tx > 0 ? row.charAt(tx - 1) : '';
            var upX = ty > 0 ? map.rows[ty - 1].charAt(tx) : '';
            if (leftX !== 'x' && upX !== 'x') {
              var rcx = (tx + 1) * TS - camX, rcy = (ty + 2) * TS - 2 - camY;
              putBlit((ty + 2) * TS - 1, rcx, rcy, 'reactor_f4', 40, 48, 20, 44, paintReactor, { v: 0 });
            }
          }
        } else if (theme === 'f5') {
          if (ch === 'V') {
            var cv = Math.floor(hash(tx, ty, 4) * 3);
            putBlit(ay, sx, sy + 2, 'crys_f5_' + cv, 28, 38, 14, 34, paintCrystalCluster, { v: cv });
          } else if (ch === 'p') {
            putBlit(ay, sx + 1, sy - 10, 'col_f5_' + (tx % 2), 22, 38, 11, 32, paintColumn,
              { v: tx % 2, pal: { o: '#0e1634', d: '#203060', m: '#33498a', l: '#6f8cc8', h: '#c0d8f8', gold: '#ffd35a', rune: '#6fe0ee' } });
          }
        }
        if (ch === 'G') {
          (function (gtx, gty) {
            var open = gateOpen(map, g);
            addObj(gty * TS + 15, function () {
              drawGateCellAt(ctx, map, gtx, gty, gtx * TS - camX, gty * TS - camY, t, open, theme);
            });
          })(tx, ty);
        }
      }
    }

    /* events: exits, chests, encounters, switches, fountain, crystal, quest props */
    function queueEvent(ev, res, base) {
      var ex = ev.x * TS + 8, ey = ev.y * TS + 14;
      var sx = ex - camX, sy = ey - camY;
      if (sx < -56 || sx > VIEW_W + 56 || sy < -80 || sy > VIEW_H + 72) return;
      if (ev.type === 'south') {
        if (map.theme === 'wild') putLocal(ey, sx, sy, paintExitSouthWild);
        else putLocal(ey, sx, sy, function (c, tt) { paintExitSouthFloor(c, map.theme, tt); });
        return;
      }
      if (ev.type === 'north') {
        if (map.theme === 'wild') putLocal(ey, sx, sy, paintTowerDoorWild);
        else if (res === 'north') putLocal(ey, sx, sy, function (c, tt) { paintExitNorthFloor(c, map.theme, tt); });
        else putLocal(ey, sx, sy, function (c, tt) { paintLockedNorth(c, map.theme, tt); });
        return;
      }
      if (ev.type === 'crystal') {
        var st = crystalDone(g) ? 2 : (tidekeeperDone(g) ? 1 : 0);
        addObj(ey, function () { drawCrystalMap(ctx, sx, sy, st, t); });
        return;
      }
      if (res === 'wall' || res === 'floor') {
        if (ev.type === 'shrine' && res === 'wall') {
          addObj(ey, function () { drawShrineProp(ctx, sx, sy, t, true); });
        }
        return;
      }
      switch (ev.type) {
        case 'chest':
          addObj(ey, function () { drawChestProp(ctx, sx, sy, t); });
          break;
        case 'fight':
          addObj(ey, function () { drawFightMarker(ctx, ev, sx, sy, t); });
          break;
        case 'drain':
          addObj(ey, function () { drawDrainProp(ctx, sx, sy, t); });
          break;
        case 'fountain':
          addObj(ey, function () { drawFountainProp(ctx, sx, sy, t); });
          break;
        case 'pet':
          addObj(ey, function () { drawPetProp(ctx, sx, sy, t); });
          break;
        case 'offering':
          addObj(ey, function () { drawOfferingProp(ctx, sx, sy, t); });
          break;
        case 'shrine':
          addObj(ey, function () { drawShrineProp(ctx, sx, sy, t, false); });
          break;
      }
    }
    for (var ei = 0; ei < map.events.length; ei++) {
      var ev = map.events[ei];
      var ebase = baseKind(map, map.rows[ev.y].charAt(ev.x), g);
      var eres = resolveEvent(map, ev, g, ebase);
      queueEvent(ev, eres, ebase);
    }

    /* party leader via Sanctuary.leader */
    var leaderSX = Math.round(footX - camX), leaderSY = Math.round(footY - camY);
    addObj(footY, function () {
      E(ctx, leaderSX, leaderSY - 1, 5, 2, '#10182a');
      var used = false;
      if (root.Sanctuary && typeof root.Sanctuary.leader === 'function') {
        try { root.Sanctuary.leader(ctx, leaderSX, leaderSY, fdir, step); used = true; } catch (err) { used = false; }
      }
      if (!used) paintFallbackLeader(ctx, leaderSX, leaderSY, fdir, step);
    });

    objs.sort(function (a, b) { return a.y - b.y; });
    for (var oi = 0; oi < objs.length; oi++) objs[oi].fn();

    /* 4 — foreground ambient particles */
    drawAmbientFront(ctx, map, camX, camY, t, g);

    if (typeof ctx.restore === 'function') ctx.restore();
  }

  var WorldMap = {
    draw: drawWorld,
    tile: tileAt,
    spawn: spawnPoint,
    events: eventsList
  };

  root.WorldMap = WorldMap;
}(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this)));
