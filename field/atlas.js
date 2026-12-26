/* Tower of Tides — Atlas
   Classic script. Evaluates content conditions and resolves map symbols,
   tiles, active events, spawns and objectives from window.Book.

   Atlas.test(g, when)            -> boolean (all listed conditions AND)
   Atlas.symbol(g, x, y)          -> resolved tile symbol or null
   Atlas.tile(g, x, y)            -> resolved tile object incl. walk boolean
   Atlas.events(g)                -> active events incl. building door events
   Atlas.spawn(mapId, name)       -> { x, y, facing } incl. auto return-<id>
   Atlas.objective(g)             -> first matching manifest objective text

   Works in the browser (window.Atlas) and in Node (globalThis.Atlas). */
(function () {
  'use strict';

  var root = typeof window !== 'undefined'
    ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);

  function isInt(v) {
    return typeof v === 'number' && isFinite(v) && v === Math.floor(v);
  }

  function isObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  function mapFor(g) {
    var book = root.Book;
    if (!book || !isObject(book.maps)) return null;
    var id = null;
    if (g && typeof g.map === 'string') id = g.map;
    else if (book.manifest && book.manifest.entry && typeof book.manifest.entry.map === 'string') {
      id = book.manifest.entry.map;
    }
    if (id === null) return null;
    var map = book.maps[id];
    return isObject(map) ? map : null;
  }

  var CONDITION_KEYS = {
    flag: true, unset: true, item: true, level: true,
    won: true, notWon: true, stage: true, map: true
  };

  var DEFAULT_W = 5;
  var DEFAULT_H = 4;
  var DEFAULT_DOOR = { x: 2, y: 3 };
  var FACING_SET = { up: true, down: true, left: true, right: true };
  var NPC_ARTS = {
    npc: true, pet: true, maren: true, elder: true, scholar: true,
    fisher: true, innkeeper: true, smith: true, merchant: true, shop: true,
    shopkeeper: true, priest: true, temple: true, shrine: true, tavern: true,
    bard: true, traveler: true, villager: true, guard: true, sailor: true,
    worker: true, child: true, cat: true, dog: true
  };

  /* Runtime-only active NPC positions. Keyed by map id, this overlay is
     shared by Atlas.events, Atlas.tile and renderers without touching the
     immutable Book maps or the save object. */
  var residentOverlay = {};

  function mapIdOf(g) {
    var book = root.Book;
    var id = null;
    if (g && typeof g.map === 'string') id = g.map;
    else if (book && book.manifest && book.manifest.entry && typeof book.manifest.entry.map === 'string') {
      id = book.manifest.entry.map;
    }
    return id;
  }

  function eventKey(e, idx) {
    if (e && typeof e.id === 'string' && e.id) return e.id;
    return '#' + idx;
  }

  function isNpcEvent(e) {
    if (!e || typeof e !== 'object') return false;
    var art = String(e.art || '').toLowerCase();
    if (art && Object.prototype.hasOwnProperty.call(NPC_ARTS, art)) return true;
    return !!e.motion;
  }

  function setNpcPositions(mapId, positions) {
    residentOverlay = {};
    if (typeof mapId !== 'string' || !mapId || !isObject(positions)) return;
    var copy = {};
    for (var key in positions) {
      if (!Object.prototype.hasOwnProperty.call(positions, key)) continue;
      var p = positions[key];
      if (!isObject(p)) continue;
      var x = Number(p.x);
      var y = Number(p.y);
      if (!isFinite(x) || !isFinite(y)) continue;
      var fx = Math.floor(x);
      var fy = Math.floor(y);
      var dx = Number(p.drawX);
      var dy = Number(p.drawY);
      if (!isFinite(dx)) dx = fx;
      if (!isFinite(dy)) dy = fy;
      var rec = { x: fx, y: fy, drawX: dx, drawY: dy };
      if (typeof p.facing === 'string' && FACING_SET[p.facing]) rec.facing = p.facing;
      if (p.walking === true || p.moving === true) rec.walking = true;
      if (typeof p.moveDir === 'string' && FACING_SET[p.moveDir]) rec.moveDir = p.moveDir;
      copy[key] = rec;
    }
    residentOverlay[mapId] = copy;
  }

  function clearNpcPositions() {
    residentOverlay = {};
  }

  function overlayFor(g) {
    var id = mapIdOf(g);
    return (id && residentOverlay[id]) ? residentOverlay[id] : null;
  }

  function activeEventPos(overlay, e, idx) {
    var x = Number(e && e.x);
    var y = Number(e && e.y);
    if (!isFinite(x)) x = 0;
    if (!isFinite(y)) y = 0;
    x = Math.floor(x);
    y = Math.floor(y);
    var facing = (e && typeof e.facing === 'string' && FACING_SET[e.facing]) ? e.facing : null;
    var drawX = x;
    var drawY = y;
    var walking = false;
    var moveDir = null;
    if (overlay) {
      var p = overlay[eventKey(e, idx)];
      if (p) {
        x = p.x;
        y = p.y;
        if (typeof p.drawX === 'number' && isFinite(p.drawX)) drawX = p.drawX;
        else drawX = x;
        if (typeof p.drawY === 'number' && isFinite(p.drawY)) drawY = p.drawY;
        else drawY = y;
        if (p.facing) facing = p.facing;
        if (p.walking === true) walking = true;
        if (typeof p.moveDir === 'string' && FACING_SET[p.moveDir]) moveDir = p.moveDir;
      }
    }
    return { x: x, y: y, facing: facing, drawX: drawX, drawY: drawY, walking: walking, moveDir: moveDir };
  }

  function test(g, when) {
    if (when === undefined || when === null) return true;
    if (!isObject(when)) return true;
    var state = isObject(g) ? g : {};
    var flags = isObject(state.flags) ? state.flags : {};
    var items = isObject(state.items) ? state.items : {};
    var won = isObject(state.won) ? state.won : {};

    for (var key in when) {
      if (!Object.prototype.hasOwnProperty.call(when, key)) continue;
      if (!Object.prototype.hasOwnProperty.call(CONDITION_KEYS, key)) {
        throw new Error('Unknown condition key "' + key + '".');
      }
      var val = when[key];
      if (key === 'flag') {
        if (!flags[val]) return false;
      } else if (key === 'unset') {
        if (flags[val]) return false;
      } else if (key === 'item') {
        if (!((Number(items[val]) || 0) > 0)) return false;
      } else if (key === 'level') {
        if (!((Number(state.level) || 0) >= (Number(val) || 0))) return false;
      } else if (key === 'won') {
        if (!won[val]) return false;
      } else if (key === 'notWon') {
        if (won[val]) return false;
      } else if (key === 'stage') {
        if (state.stage !== val) return false;
      } else if (key === 'map') {
        if (state.map !== val) return false;
      }
    }
    return true;
  }

  function symbol(g, x, y) {
    var map = mapFor(g);
    if (!map || !isInt(x) || !isInt(y)) return null;
    var rows = Array.isArray(map.rows) ? map.rows : [];
    if (y < 0 || y >= rows.length) return null;
    var row = rows[y];
    if (typeof row !== 'string' || x < 0 || x >= row.length) return null;
    var sym = row.charAt(x);
    var overlays = Array.isArray(map.overlays) ? map.overlays : [];
    for (var i = 0; i < overlays.length; i++) {
      var o = overlays[i];
      if (!o || o.x !== x || o.y !== y) continue;
      if (o.tile === undefined || o.tile === null) continue;
      if (test(g, o.when)) sym = String(o.tile);
    }
    return sym;
  }

  function templateFor(map, building) {
    if (!building) return null;
    if (isObject(building.template)) return building.template;
    if (!isObject(map.templates)) return null;
    var tpl = map.templates[building.template];
    return isObject(tpl) ? tpl : null;
  }

  function buildingActive(g, building) {
    if (!building) return false;
    if (building.when === undefined || building.when === null) return true;
    return test(g, building.when);
  }

  function doorOffset(tpl) {
    var door = isObject(tpl && tpl.door) ? tpl.door : {};
    var hasX = door.x !== undefined && door.x !== null && door.x !== '';
    var hasY = door.y !== undefined && door.y !== null && door.y !== '';
    var dx = hasX ? Number(door.x) : DEFAULT_DOOR.x;
    var dy = hasY ? Number(door.y) : DEFAULT_DOOR.y;
    if (!isFinite(dx)) dx = DEFAULT_DOOR.x;
    if (!isFinite(dy)) dy = DEFAULT_DOOR.y;
    return { x: Math.floor(dx), y: Math.floor(dy) };
  }

  function doorPos(map, building) {
    if (!building) return null;
    var tpl = templateFor(map, building);
    var off = doorOffset(tpl);
    var bx = Number(building.x);
    var by = Number(building.y);
    if (!isFinite(bx) || !isFinite(by)) return null;
    return { x: Math.floor(bx) + off.x, y: Math.floor(by) + off.y };
  }

  function inBuildingFootprint(map, g, building, x, y) {
    if (!buildingActive(g, building)) return false;
    var tpl = templateFor(map, building) || {};
    var w = Number(tpl.w);
    var h = Number(tpl.h);
    var bx = Number(building.x);
    var by = Number(building.y);
    if (!isFinite(bx) || !isFinite(by)) return false;
    if (!isFinite(w) || w < 1) w = DEFAULT_W;
    if (!isFinite(h) || h < 1) h = DEFAULT_H;
    w = Math.floor(w);
    h = Math.floor(h);
    bx = Math.floor(bx);
    by = Math.floor(by);
    return x >= bx && x < bx + w && y >= by && y < by + h;
  }

  function tile(g, x, y, opts) {
    var map = mapFor(g);
    if (!map || !isInt(x) || !isInt(y)) return { art: 'void', walk: false };
    var sym = symbol(g, x, y);
    if (sym === null) return { art: 'void', walk: false };
    var defs = isObject(map.tiles) ? map.tiles : {};
    var def = Object.prototype.hasOwnProperty.call(defs, sym) ? defs[sym] : null;
    if (!isObject(def)) return { art: 'void', walk: false, symbol: sym };

    var out = {};
    var k;
    for (k in def) {
      if (Object.prototype.hasOwnProperty.call(def, k)) out[k] = def[k];
    }
    if (out.art === undefined) out.art = 'void';
    out.symbol = sym;
    out.walk = !!def.walk;
    var ignoreNpc = !!(opts && opts.ignoreNpc);

    if (out.walk) {
      var buildings = Array.isArray(map.buildings) ? map.buildings : [];
      for (var i = 0; i < buildings.length; i++) {
        if (inBuildingFootprint(map, g, buildings[i], x, y)) {
          out.walk = false;
          break;
        }
      }
    }

    if (out.walk) {
      var overlay = overlayFor(g);
      var events = Array.isArray(map.events) ? map.events : [];
      for (var j = 0; j < events.length; j++) {
        var e = events[j];
        if (!e || !test(g, e.when)) continue;
        var pos = activeEventPos(overlay, e, j);
        if (pos.x === x && pos.y === y) {
          if (ignoreNpc && isNpcEvent(e)) continue;
          out.walk = false;
          break;
        }
      }
    }

    if (out.walk) {
      var blds = Array.isArray(map.buildings) ? map.buildings : [];
      for (var b = 0; b < blds.length; b++) {
        var inst = blds[b];
        if (!buildingActive(g, inst)) continue;
        var dp = doorPos(map, inst);
        if (dp && dp.x === x && dp.y === y) {
          out.walk = false;
          break;
        }
      }
    }

    return out;
  }

  function pickText(b, tpl, key) {
    if (b && typeof b[key] === 'string' && b[key]) return b[key];
    if (tpl && typeof tpl[key] === 'string' && tpl[key]) return tpl[key];
    return '';
  }

  function pickValue(b, tpl, key) {
    if (b && Object.prototype.hasOwnProperty.call(b, key) && b[key] !== undefined && b[key] !== null) {
      return b[key];
    }
    if (tpl && Object.prototype.hasOwnProperty.call(tpl, key) && tpl[key] !== undefined && tpl[key] !== null) {
      return tpl[key];
    }
    return undefined;
  }

  function buildings(g) {
    var map = mapFor(g);
    if (!map) return [];
    var out = [];
    var list = Array.isArray(map.buildings) ? map.buildings : [];
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      if (!isObject(b)) continue;
      var tpl = templateFor(map, b) || {};
      var door = doorOffset(tpl);
      var bx = Number(b.x);
      var by = Number(b.y);
      if (!isFinite(bx)) bx = 0;
      if (!isFinite(by)) by = 0;
      bx = Math.floor(bx);
      by = Math.floor(by);
      var w = Number(tpl.w);
      var h = Number(tpl.h);
      if (!isFinite(w) || w < 1) w = DEFAULT_W;
      if (!isFinite(h) || h < 1) h = DEFAULT_H;
      var art = pickText(b, tpl, 'art') || 'cottage';
      var style = pickText(b, tpl, 'style');
      var roof = pickText(b, tpl, 'roof');
      var walls = pickText(b, tpl, 'walls');
      var sign = pickValue(b, tpl, 'sign');
      var cases = Array.isArray(b.cases) ? b.cases : (Array.isArray(tpl.cases) ? tpl.cases : []);
      out.push({
        id: b.id,
        x: bx,
        y: by,
        w: Math.floor(w),
        h: Math.floor(h),
        art: art,
        style: style,
        roof: roof,
        walls: walls,
        sign: sign,
        template: typeof b.template === 'string' ? b.template : '',
        door: door,
        doorX: bx + door.x,
        doorY: by + door.y,
        cases: cases,
        active: buildingActive(g, b)
      });
    }
    return out;
  }

  function events(g) {
    var map = mapFor(g);
    if (!map) return [];
    var out = [];
    var overlay = overlayFor(g);
    var list = Array.isArray(map.events) ? map.events : [];
    var i;
    for (i = 0; i < list.length; i++) {
      var e = list[i];
      if (!e || !test(g, e.when)) continue;
      if (isNpcEvent(e) && overlay && overlay[eventKey(e, i)]) {
        var copy = {};
        for (var key in e) {
          if (Object.prototype.hasOwnProperty.call(e, key)) copy[key] = e[key];
        }
        var pos = activeEventPos(overlay, e, i);
        copy.x = pos.x;
        copy.y = pos.y;
        copy.drawX = pos.drawX;
        copy.drawY = pos.drawY;
        if (pos.walking) copy.walking = true;
        if (pos.moveDir) copy.moveDir = pos.moveDir;
        copy.facing = pos.facing || (typeof copy.facing === 'string' && FACING_SET[copy.facing] ? copy.facing : 'down');
        out.push(copy);
      } else {
        out.push(e);
      }
    }
    var builds = Array.isArray(map.buildings) ? map.buildings : [];
    for (i = 0; i < builds.length; i++) {
      var b = builds[i];
      if (!isObject(b) || !buildingActive(g, b)) continue;
      var tpl = templateFor(map, b);
      if (!tpl) tpl = {};
      var dp = doorPos(map, b);
      if (!dp) continue;
      var door = isObject(tpl.door) ? tpl.door : {};
      var ev = {
        id: b.id,
        x: dp.x,
        y: dp.y,
        art: b.doorArt || tpl.doorArt || door.art || 'door',
        cases: Array.isArray(b.cases) ? b.cases : (Array.isArray(tpl.cases) ? tpl.cases : []),
        building: b.id,
        template: typeof b.template === 'string' ? b.template : '',
        _building: b.id
      };
      if (b.when !== undefined) ev.when = b.when;
      if (b.name !== undefined) ev.name = b.name;
      else if (b.speaker !== undefined) ev.name = b.speaker;
      else if (tpl.name !== undefined) ev.name = tpl.name;
      out.push(ev);
    }
    return out;
  }

  function spawn(mapId, name) {
    var book = root.Book;
    if (!book || !isObject(book.maps)) return null;
    var map = book.maps[mapId];
    if (!isObject(map)) return null;

    if (typeof name === 'string' && isObject(map.spawns) &&
        Object.prototype.hasOwnProperty.call(map.spawns, name)) {
      var s = map.spawns[name];
      if (s && typeof s === 'object') {
        return {
          x: s.x,
          y: s.y,
          facing: s.facing || 'up'
        };
      }
    }

    if (typeof name === 'string' && name.indexOf('return-') === 0) {
      var id = name.slice('return-'.length);
      var builds = Array.isArray(map.buildings) ? map.buildings : [];
      for (var i = 0; i < builds.length; i++) {
        var b = builds[i];
        if (!b || b.id !== id) continue;
        var dp = doorPos(map, b);
        if (dp) return { x: dp.x, y: dp.y + 1, facing: 'down' };
      }
    }

    return null;
  }

  function objective(g) {
    var book = root.Book;
    var list = book && book.manifest && Array.isArray(book.manifest.objectives)
      ? book.manifest.objectives
      : [];
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (o && test(g, o.when)) {
        return typeof o.text === 'string' ? o.text : '';
      }
    }
    return '';
  }

  var Atlas = {
    test: test,
    symbol: symbol,
    tile: tile,
    events: events,
    buildings: buildings,
    spawn: spawn,
    objective: objective,
    setNpcPositions: setNpcPositions,
    clearNpcPositions: clearNpcPositions
  };

  root.Atlas = Atlas;
  if (typeof module !== 'undefined' && module.exports) module.exports = Atlas;
})();
