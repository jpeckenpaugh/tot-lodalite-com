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

  function doorPos(map, building) {
    var tpl = templateFor(map, building);
    if (!tpl || !isObject(tpl.door)) return null;
    var bx = Number(building.x);
    var by = Number(building.y);
    var dx = Number(tpl.door.x);
    var dy = Number(tpl.door.y);
    if (!isFinite(bx) || !isFinite(by) || !isFinite(dx) || !isFinite(dy)) return null;
    return { x: Math.floor(bx) + Math.floor(dx), y: Math.floor(by) + Math.floor(dy) };
  }

  function inBuildingFootprint(map, g, building, x, y) {
    if (!buildingActive(g, building)) return false;
    var tpl = templateFor(map, building);
    if (!tpl) return false;
    var w = Number(tpl.w);
    var h = Number(tpl.h);
    var bx = Number(building.x);
    var by = Number(building.y);
    if (!isFinite(bx) || !isFinite(by) || !isFinite(w) || !isFinite(h)) return false;
    return x >= bx && x < bx + w && y >= by && y < by + h;
  }

  function tile(g, x, y) {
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
      var events = Array.isArray(map.events) ? map.events : [];
      for (var j = 0; j < events.length; j++) {
        var e = events[j];
        if (e && e.x === x && e.y === y && test(g, e.when)) {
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

  function buildings(g) {
    var map = mapFor(g);
    if (!map) return [];
    var out = [];
    var list = Array.isArray(map.buildings) ? map.buildings : [];
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      if (!isObject(b)) continue;
      var tpl = templateFor(map, b) || {};
      var door = isObject(tpl.door) ? tpl.door : { x: 0, y: 0 };
      var bx = Number(b.x);
      var by = Number(b.y);
      if (!isFinite(bx)) bx = 0;
      if (!isFinite(by)) by = 0;
      bx = Math.floor(bx);
      by = Math.floor(by);
      var dx = Number(door.x);
      var dy = Number(door.y);
      if (!isFinite(dx)) dx = 0;
      if (!isFinite(dy)) dy = 0;
      dx = Math.floor(dx);
      dy = Math.floor(dy);
      var w = Number(tpl.w);
      var h = Number(tpl.h);
      if (!isFinite(w) || w < 1) w = 1;
      if (!isFinite(h) || h < 1) h = 1;
      var cases = Array.isArray(b.cases) ? b.cases : (Array.isArray(tpl.cases) ? tpl.cases : []);
      out.push({
        id: b.id,
        x: bx,
        y: by,
        w: Math.floor(w),
        h: Math.floor(h),
        art: b.art || tpl.art || 'cottage',
        template: typeof b.template === 'string' ? b.template : '',
        door: { x: dx, y: dy },
        doorX: bx + dx,
        doorY: by + dy,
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
    var list = Array.isArray(map.events) ? map.events : [];
    var i;
    for (i = 0; i < list.length; i++) {
      var e = list[i];
      if (e && test(g, e.when)) out.push(e);
    }
    var builds = Array.isArray(map.buildings) ? map.buildings : [];
    for (i = 0; i < builds.length; i++) {
      var b = builds[i];
      if (!isObject(b) || !buildingActive(g, b)) continue;
      var tpl = templateFor(map, b);
      if (!tpl) continue;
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
    objective: objective
  };

  root.Atlas = Atlas;
  if (typeof module !== 'undefined' && module.exports) module.exports = Atlas;
})();
